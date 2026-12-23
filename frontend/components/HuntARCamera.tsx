'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Navigation2,
  MapPin,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  Radar,
  Camera,
} from 'lucide-react';
import { useHunt, DiscoverResult, assertPresentedKey } from '../context/HuntContext';
import { trackEvent } from '../lib/observability/analytics';
import { huntsApi } from '../lib/api/hunts.api';
import { readGuestToken, serverIdFor, serverNodeIdFor } from '../services/remoteGameRepository';
import { CameraQRPuzzleBody } from './CameraQRPuzzle';
import type { HuntCharacter } from '../types/hunt';
import { useGame } from '../context/GameContext';
import { useCameraStream } from '../hooks/useCameraStream';
import { useDeviceOrientation } from '../hooks/useDeviceOrientation';
import {
  computeARPlacement,
  computeARCanvasFrame,
  ARPlacement,
  AR_SCENE_DEPTH,
  ARViewportBox,
} from '../utils/arPlacement';
import {
  ARSceneView,
  AR_BUBBLE_FALLBACK_HEIGHT,
  AR_BUBBLE_TAIL_GAP,
  AR_BANNER_CARD_FALLBACK_HEIGHT,
  AR_CARD_GAP,
  AR_COMBINED_CARD_FALLBACK_HEIGHT,
} from './ar/ARSceneView';
import { getHuntCharacterMeta, getHuntCharacterSizing } from './ar/characters';
import { MeetingPanel } from './ar/MeetingPanel';
import { KeyGatePanel } from './ar/KeyGatePanel';
import { QuizGatePanel } from './ar/QuizGatePanel';
import { RevealDetails, RevealOverlay, VideoPlaybackChip } from './ar/RevealOverlay';
import type { CharacterAsset } from '../services/characterAssets';
import { getCharacterAssetSizing, loadCharacterAssets } from '../services/characterAssets';
import type { SponsorBanner } from '../services/sponsorBanners';
import { loadSponsorBanners } from '../services/sponsorBanners';
import { KeyInHand } from './KeyInHand';
import { LocationStatus } from './LocationStatus';
import { formatDistance, meetingAnchor } from '../utils/geo';
import { triggerHaptic, playSoundEffect } from '../utils/sound';

/** Milliseconds the player must hold aim + range before the character is sighted. */
const LOCK_ON_MS = 900;
/** Screen space reserved for HUD overlays so the model never hides behind them. */
const TOP_HUD_RESERVE_PX = 104;
const BOTTOM_HUD_RESERVE_PX = 128;
const KEY_PANEL_RESERVE_PX = 208;
const QUIZ_PANEL_RESERVE_PX = 340;
/** Smallest share of the viewport height the character keeps for itself. */
const MIN_MODEL_BAND_FRACTION = 0.18;

interface HuntARCameraProps {
  /** Mounts the fullscreen camera experience while true. */
  open: boolean;
  /** User backed out — a pending key entry is dropped and re-earned on reopen. */
  onClose: () => void;
  /** Fires when the player dismisses a finished reveal. */
  onDiscoveryComplete?: (result: DiscoverResult) => void;
  /** First location's character shown in the opening `meeting` phase. */
  meetingCharacter?: HuntCharacter | null;
  /** The player dismissed the opening meeting and is ready to walk. */
  onMeetingComplete?: () => void;
  /** Character standing at the current stop's pin (supplied by `HuntContext`). */
  metCharacter?: HuntCharacter | null;
}

type ARPhase = 'meeting' | 'hunting' | 'key' | 'qr' | 'photo' | 'quiz' | 'reveal';

/**
 * Fullscreen geo-AR view orchestrator.
 *
 * Delegates camera stream lifecycle to `useCameraStream` and each docked phase
 * UI to `MeetingPanel`, `KeyGatePanel`, `QuizGatePanel`, and `RevealOverlay`,
 * while also hosting the optional `QR_SCAN`, `PHOTO_PROOF`, and paid-hint
 * challenge flows.
 */
export function HuntARCamera({
  open,
  onClose,
  onDiscoveryComplete,
  meetingCharacter = null,
  onMeetingComplete,
  metCharacter = null,
}: HuntARCameraProps) {
  const { activeGame, currentCharacter, discoverCurrentCharacter } = useHunt();
  const { userLocation } = useGame();
  const { videoRef, cameraState, cameraError, startCamera, stopCamera } = useCameraStream();

  const sightedRef = useRef(false);
  const meetingGreetedRef = useRef(false);

  const [lockRatio, setLockRatio] = useState(0);
  const [isLocking, setIsLocking] = useState(false);
  const [rendererAvailable, setRendererAvailable] = useState(true);
  const [dims, setDims] = useState({ width: 0, height: 0 });
  const [phase, setPhase] = useState<ARPhase>('hunting');

  // Key gate state (shared across key -> qr / quiz -> discoverCurrentCharacter)
  const [keyInput, setKeyInput] = useState('');
  const [keyError, setKeyError] = useState<string | null>(null);
  const [presenting, setPresenting] = useState(false);

  // Competition challenge states (QR_SCAN, PHOTO_PROOF, paid hints)
  const [qrError, setQrError] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState('');
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [hintPenaltyNotice, setHintPenaltyNotice] = useState<string | null>(null);
  const [hintBusy, setHintBusy] = useState(false);

  // Reveal & media state
  const [reveal, setReveal] = useState<DiscoverResult | null>(null);
  const [revealedStop, setRevealedStop] = useState<HuntCharacter | null>(null);
  const [videoPaused, setVideoPaused] = useState(false);
  const [mediaCue, setMediaCue] = useState(0);

  // Deployment rosters & responsive layout state
  const [characterAssets, setCharacterAssets] = useState<CharacterAsset[]>([]);
  const [sponsorBanners, setSponsorBanners] = useState<SponsorBanner[]>([]);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [topDialogueHeightPx, setTopDialogueHeightPx] = useState(0);

  const handleBubbleHeightChange = useCallback((heightPx: number) => {
    if (heightPx > 0) setTopDialogueHeightPx(heightPx);
  }, []);

  // Track viewport size for framing maths and canvas bounds.
  useEffect(() => {
    if (!open) return;
    const onResize = () => setDims({ width: window.innerWidth, height: window.innerHeight });
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  const stopCharacter = currentCharacter ?? revealedStop;
  const activeCharacter =
    phase === 'meeting'
      ? meetingCharacter ?? reveal?.character ?? stopCharacter
      : reveal?.character ?? metCharacter ?? stopCharacter;

  useEffect(() => {
    if (!activeCharacter?.characterAssetId) return;
    let mounted = true;
    loadCharacterAssets()
      .then((assets) => {
        if (mounted) setCharacterAssets(assets);
      })
      .catch((loadError) => {
        console.warn('Could not load the selected camera character:', loadError);
      });
    return () => {
      mounted = false;
    };
  }, [activeCharacter?.characterAssetId]);

  useEffect(() => {
    let mounted = true;
    loadSponsorBanners()
      .then((banners) => {
        if (mounted) setSponsorBanners(banners);
      })
      .catch((loadError) => {
        console.warn('Could not load sponsor banners:', loadError);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const characterAsset = useMemo(
    () => characterAssets.find((asset) => asset.id === activeCharacter?.characterAssetId) ?? null,
    [activeCharacter?.characterAssetId, characterAssets],
  );
  const sponsorBanner = useMemo(
    () => sponsorBanners.find((banner) => banner.id === stopCharacter?.sponsorBannerId) ?? null,
    [sponsorBanners, stopCharacter],
  );

  const isVideoCharacter = characterAsset?.kind === 'video';
  const canPauseVideo = isVideoCharacter && (phase === 'meeting' || phase === 'reveal');
  const revealSpeaker = characterAsset?.name ?? reveal?.character.name ?? null;
  const renderCharacterType = characterAsset?.fallbackType ?? activeCharacter?.characterType;

  const target = useMemo(() => {
    if (!stopCharacter) return null;
    if (phase === 'meeting') {
      if (!userLocation) return null;
      return { ...meetingAnchor(userLocation), altitudeMeters: 0 };
    }
    return {
      latitude: stopCharacter.latitude,
      longitude: stopCharacter.longitude,
      altitudeMeters: stopCharacter.altitudeMeters,
    };
  }, [stopCharacter, phase, userLocation]);

  const orientation = useDeviceOrientation(open && phase !== 'meeting' ? target : null);

  const placement = useMemo<ARPlacement | null>(() => {
    if (!open || !userLocation || !target || dims.width === 0) return null;
    if (phase === 'meeting') {
      return computeARPlacement({
        userLocation,
        target,
        headingDeg: 0,
        pitchRad: 0,
        screenW: dims.width,
        screenH: dims.height,
      });
    }
    if (orientation.heading === null) return null;
    return computeARPlacement({
      userLocation,
      target,
      headingDeg: orientation.heading,
      pitchRad: orientation.pitch,
      screenW: dims.width,
      screenH: dims.height,
    });
  }, [
    open,
    userLocation,
    target,
    phase,
    orientation.heading,
    orientation.pitch,
    dims.width,
    dims.height,
  ]);

  const characterSizing = useMemo(() => {
    if (!activeCharacter) return null;
    return characterAsset
      ? getCharacterAssetSizing(characterAsset)
      : getHuntCharacterSizing(renderCharacterType ?? activeCharacter.characterType);
  }, [activeCharacter, characterAsset, renderCharacterType]);

  const characterMeta = useMemo(() => {
    if (!activeCharacter) return null;
    const fallbackType = renderCharacterType ?? activeCharacter.characterType;
    const meta = getHuntCharacterMeta(fallbackType);
    return characterAsset ? { ...meta, accent: characterAsset.accent } : meta;
  }, [activeCharacter, characterAsset, renderCharacterType]);

  const hudSafeTopPx = 16 + TOP_HUD_RESERVE_PX;
  const hudSafeBottomPx = Math.max(
    dims.height -
      (phase === 'key'
        ? KEY_PANEL_RESERVE_PX
        : phase === 'quiz' || phase === 'qr' || phase === 'photo' || phase === 'meeting'
          ? QUIZ_PANEL_RESERVE_PX
          : BOTTOM_HUD_RESERVE_PX),
    hudSafeTopPx,
  );
  const availableHeadroomPx = Math.max(
    hudSafeBottomPx - hudSafeTopPx - dims.height * MIN_MODEL_BAND_FRACTION,
    0,
  );
  const revealHasCard = Boolean(reveal && !reveal.isFinal);
  const wantsHeadBubble =
    cameraState === 'active' &&
    activeCharacter !== null &&
    (phase === 'hunting' ? Boolean(stopCharacter?.hint) : phase === 'meeting' || revealHasCard);
  const bannerCardWanted =
    sponsorBanner !== null &&
    cameraState === 'active' &&
    activeCharacter !== null &&
    (phase === 'meeting' ||
      phase === 'hunting' ||
      phase === 'key' ||
      phase === 'quiz' ||
      phase === 'reveal');
  const wantsTopDialogue = bannerCardWanted || (sponsorBanner === null && wantsHeadBubble);
  const desiredTopReservePx = !wantsTopDialogue
    ? 0
    : bannerCardWanted
      ? Math.max(
          topDialogueHeightPx,
          phase === 'reveal' ? AR_COMBINED_CARD_FALLBACK_HEIGHT : AR_BANNER_CARD_FALLBACK_HEIGHT,
        ) +
        AR_CARD_GAP +
        8
      : Math.max(topDialogueHeightPx, AR_BUBBLE_FALLBACK_HEIGHT) + AR_BUBBLE_TAIL_GAP + 8;
  const topReservePx = Math.min(desiredTopReservePx, availableHeadroomPx);
  const topDialogueFits = topReservePx >= desiredTopReservePx;

  const identified =
    isLocking ||
    phase === 'meeting' ||
    phase === 'key' ||
    phase === 'quiz' ||
    phase === 'reveal';

  const viewport = useMemo<ARViewportBox>(
    () => ({
      widthPx: dims.width,
      heightPx: dims.height,
      safeTopPx: hudSafeTopPx + topReservePx,
      safeBottomPx: hudSafeBottomPx,
    }),
    [dims, hudSafeTopPx, hudSafeBottomPx, topReservePx],
  );

  const canvasFrame = useMemo(
    () =>
      placement && characterSizing
        ? computeARCanvasFrame(placement, characterSizing, viewport, AR_SCENE_DEPTH, {
            identified,
          })
        : null,
    [placement, characterSizing, viewport, identified],
  );

  // Open/close lifecycle: reset discovery state, ask iOS for motion permission, start camera.
  useEffect(() => {
    if (!open) return;
    sightedRef.current = false;
    setLockRatio(0);
    setIsLocking(false);
    setRendererAvailable(true);
    setPhase(meetingCharacter ? 'meeting' : 'hunting');
    setReveal(null);
    setRevealedStop(null);
    setKeyInput('');
    setKeyError(null);
    setPresenting(false);
    setQrError(null);
    setPhotoNote('');
    setPhotoUploading(false);
    setPhotoStatus(null);
    setPhotoError(null);
    setHintPenaltyNotice(null);
    setMediaCue(0);
    setVideoPaused(false);
    void orientation.requestOrientationPermission();
    void startCamera();
    return () => {
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Synchronise opening meeting phase with parent prop.
  useEffect(() => {
    if (!open) return;
    if (meetingCharacter && phase !== 'meeting') {
      setPhase('meeting');
      return;
    }
    if (!meetingCharacter && phase === 'meeting') setPhase('hunting');
  }, [open, meetingCharacter, phase]);

  // Escape-to-close + body scroll lock.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  // Lift docked forms above the mobile on-screen keyboard.
  useEffect(() => {
    if (!open) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      const covered = Math.max(window.innerHeight - vv.height - vv.offsetTop, 0);
      setKeyboardInset(covered > 80 ? Math.round(covered) : 0);
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      setKeyboardInset(0);
    };
  }, [open]);

  const canLock =
    open &&
    phase === 'hunting' &&
    placement !== null &&
    stopCharacter !== null &&
    cameraState === 'active' &&
    placement.isWithinAimCone &&
    placement.distanceMeters <= stopCharacter.radiusMeters;

  const handleSighted = useCallback(() => {
    if (sightedRef.current) return;
    sightedRef.current = true;
    triggerHaptic('success');
    playSoundEffect('correct');
    setKeyError(null);
    setPhase('key');
  }, []);

  useEffect(() => {
    if (!canLock) {
      setLockRatio(0);
      setIsLocking(false);
      return;
    }
    setIsLocking(true);
    const startedAt = Date.now();
    const interval = setInterval(() => {
      const ratio = Math.min((Date.now() - startedAt) / LOCK_ON_MS, 1);
      setLockRatio(ratio);
      if (ratio >= 1) {
        clearInterval(interval);
        handleSighted();
      }
    }, 60);
    return () => clearInterval(interval);
  }, [canLock, handleSighted]);

  const beginMeeting = useCallback(() => {
    setReveal(null);
    setVideoPaused(false);
    setPhase('meeting');
    triggerHaptic('success');
    setMediaCue((cue) => cue + 1);
  }, []);

  useEffect(() => {
    if (!open || phase !== 'meeting' || !meetingCharacter) {
      meetingGreetedRef.current = false;
      return;
    }
    if (meetingGreetedRef.current) return;
    meetingGreetedRef.current = true;
    beginMeeting();
  }, [open, phase, meetingCharacter, beginMeeting]);

  const quizQuestions = currentCharacter?.questions ?? [];

  const beginReveal = useCallback((result: DiscoverResult, stop: HuntCharacter) => {
    setKeyInput('');
    setKeyError(null);
    setRevealedStop(stop);
    setReveal(result);
    setVideoPaused(false);
    setPhase('reveal');
    triggerHaptic('success');
    playSoundEffect(result.isFinal ? 'level_up' : 'correct');
    setMediaCue((cue) => cue + 1);
  }, []);

  const handlePresentKey = useCallback(async () => {
    if (presenting || phase !== 'key') return;
    setPresenting(true);
    try {
      const character = currentCharacter;
      if (!character) {
        setKeyError('This hunt has nothing left to discover.');
        return;
      }
      if (character.challengeType === 'QR_SCAN' && character.qrExpectedValue) {
        assertPresentedKey(character, keyInput);
        trackEvent('key_presented', {
          stopId: character.id,
          stopOrder: character.order,
          hasQuestions: Boolean(character.questions?.length),
          matched: true,
        });
        setKeyError(null);
        setQrError(null);
        stopCamera();
        setPhase('qr');
        triggerHaptic('success');
        playSoundEffect('correct');
        return;
      }
      if (character.challengeType === 'PHOTO_PROOF') {
        assertPresentedKey(character, keyInput);
        trackEvent('key_presented', {
          stopId: character.id,
          stopOrder: character.order,
          hasQuestions: false,
          matched: true,
        });
        setKeyError(null);
        setPhotoError(null);
        setPhotoStatus(null);
        setPhase('photo');
        triggerHaptic('success');
        playSoundEffect('correct');
        return;
      }
      if (character.questions && character.questions.length > 0) {
        assertPresentedKey(character, keyInput);
        trackEvent('key_presented', {
          stopId: character.id,
          stopOrder: character.order,
          hasQuestions: true,
          matched: true,
        });
        setKeyError(null);
        setPhase('quiz');
        triggerHaptic('success');
        playSoundEffect('correct');
        return;
      }
      const result = await discoverCurrentCharacter(keyInput);
      if (!result) {
        setKeyError('This hunt has nothing left to discover.');
        return;
      }
      trackEvent('key_presented', {
        stopId: character.id,
        stopOrder: character.order,
        hasQuestions: false,
        matched: true,
      });
      beginReveal(result, character);
    } catch (err) {
      trackEvent('key_presented', {
        stopId: currentCharacter?.id ?? null,
        hasQuestions: Boolean(currentCharacter?.questions?.length),
        matched: false,
      });
      setKeyError(err instanceof Error ? err.message : 'That key does not match — try again.');
      triggerHaptic('warning');
      playSoundEffect('wrong');
    } finally {
      setPresenting(false);
    }
  }, [presenting, phase, currentCharacter, keyInput, discoverCurrentCharacter, beginReveal, stopCamera]);

  const handleQrSolved = useCallback(
    async (value: string) => {
      const stop = currentCharacter;
      if (!stop || !stop.qrExpectedValue) return;
      const matched = value.trim().toLowerCase() === stop.qrExpectedValue.trim().toLowerCase();
      if (!matched) {
        setQrError("That QR code doesn't match this location. Try again.");
        triggerHaptic('warning');
        playSoundEffect('wrong');
        return;
      }
      setQrError(null);
      void startCamera();
      if (stop.questions && stop.questions.length > 0) {
        setPhase('quiz');
        triggerHaptic('success');
        playSoundEffect('correct');
        return;
      }
      try {
        const result = await discoverCurrentCharacter(keyInput);
        if (result) beginReveal(result, stop);
      } catch (err) {
        setQrError(err instanceof Error ? err.message : 'Could not unlock stop.');
      }
    },
    [currentCharacter, startCamera, discoverCurrentCharacter, keyInput, beginReveal],
  );

  const handlePhotoUpload = useCallback(
    async (file: File | undefined) => {
      if (!file || !currentCharacter || !activeGame || photoUploading) return;
      setPhotoUploading(true);
      setPhotoError(null);
      setPhotoStatus(null);
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Could not read the selected photo.'));
          reader.readAsDataURL(file);
        });
        const serverId = await serverIdFor(activeGame.id);
        const serverNodeId = await serverNodeIdFor(activeGame.id, currentCharacter.id);
        const guestToken = (await readGuestToken(serverId)) ?? undefined;
        await huntsApi.submitPhotoProof(serverId, {
          nodeId: serverNodeId,
          dataUrl,
          note: photoNote.trim() || undefined,
          ...(guestToken ? { guestToken } : {}),
        });
        setPhotoStatus('Photo submitted! Waiting for host approval to clear this stop.');
        triggerHaptic('success');
      } catch (err) {
        setPhotoError(err instanceof Error ? err.message : 'Photo upload failed.');
        triggerHaptic('warning');
      } finally {
        setPhotoUploading(false);
      }
    },
    [currentCharacter, activeGame, photoUploading, photoNote],
  );

  const handleUnlockHint = useCallback(async () => {
    if (!currentCharacter || !activeGame || hintBusy) return;
    setHintBusy(true);
    try {
      const serverId = await serverIdFor(activeGame.id);
      const serverNodeId = await serverNodeIdFor(activeGame.id, currentCharacter.id);
      const guestToken = (await readGuestToken(serverId)) ?? undefined;
      const res = await huntsApi.useHint(serverId, {
        nodeId: serverNodeId,
        ...(guestToken ? { guestToken } : {}),
      });
      setHintPenaltyNotice(
        res.alreadyUnlocked
          ? `Hint unlocked: ${res.hint}`
          : `Hint unlocked (-${res.penaltyPointsApplied} pts / +${res.penaltySecondsApplied}s): ${res.hint}`,
      );
      triggerHaptic('light');
    } catch {
      setHintPenaltyNotice(currentCharacter.hint || 'No extra hint configured.');
    } finally {
      setHintBusy(false);
    }
  }, [currentCharacter, activeGame, hintBusy]);

  const handleQuizAllPassed = useCallback(async () => {
    const stop = currentCharacter;
    if (!stop) return;
    const result = await discoverCurrentCharacter(keyInput);
    if (!result) {
      throw new Error('This hunt has nothing left to discover.');
    }
    beginReveal(result, stop);
  }, [currentCharacter, discoverCurrentCharacter, keyInput, beginReveal]);

  const handleReplayVideo = useCallback(() => {
    setVideoPaused(false);
    setMediaCue((cue) => cue + 1);
  }, []);

  const handleRevealContinue = useCallback(() => {
    if (!reveal) return;
    setVideoPaused(false);
    setMediaCue(0);
    onDiscoveryComplete?.(reveal);
    if (reveal.isFinal) return;
    setReveal(null);
    setRevealedStop(null);
    setPhase('hunting');
    setKeyError(null);
    setLockRatio(0);
    setIsLocking(false);
    sightedRef.current = false;
  }, [reveal, onDiscoveryComplete]);

  if (!open) return null;

  const showEdgeArrow =
    phase === 'hunting' && placement !== null && !placement.isInView && activeCharacter !== null;
  const turnRight = (placement?.turnDeltaDeg ?? 0) > 0;
  const sensorMode = orientation.isAutoAiming ? 'AUTO' : 'LIVE';
  const sensorTint = orientation.isAutoAiming ? '#fbbf24' : '#10b981';

  const guidance = (() => {
    if (reveal) {
      return reveal.isFinal
        ? 'Last find — press Finish hunt when you are ready'
        : `Key received — next location: ${reveal.nextCharacter?.name ?? 'coming up'}`;
    }
    if (phase === 'meeting' && activeCharacter) {
      return `${activeCharacter.name} has your clue and key — then walk to ${activeCharacter.name}`;
    }
    if (phase === 'key' && stopCharacter) {
      return `At ${stopCharacter.name} — present your key below`;
    }
    if (phase === 'qr' && stopCharacter) {
      return `Key accepted — scan the QR code at ${stopCharacter.name}`;
    }
    if (phase === 'photo' && stopCharacter) {
      return `Key accepted — submit photo proof for ${stopCharacter.name}`;
    }
    if (phase === 'quiz' && stopCharacter) {
      return `Key accepted — answer ${quizQuestions.length} question${
        quizQuestions.length === 1 ? '' : 's'
      } to open ${stopCharacter.name}`;
    }
    if (cameraState === 'starting') return 'Starting camera…';
    if (cameraState === 'error') return 'Camera unavailable';
    if (!userLocation) return 'Acquiring GPS signal…';
    if (!placement || activeCharacter === null) return 'Calibrating sensors…';
    if (stopCharacter && placement.distanceMeters > stopCharacter.radiusMeters) {
      return `Move closer — ${formatDistance(placement.distanceMeters)} to go`;
    }
    if (!placement.isInView) {
      return `Turn ${placement.turnDeltaDeg > 0 ? 'right' : 'left'} ${Math.abs(
        Math.round(placement.turnDeltaDeg),
      )}°`;
    }
    if (Math.abs(placement.tiltDeltaDeg) > 6) {
      return `Tilt ${placement.tiltDeltaDeg > 0 ? 'up' : 'down'} ${Math.abs(
        Math.round(placement.tiltDeltaDeg),
      )}°`;
    }
    if (!placement.isWithinAimCone) return 'Almost there — centre the character';
    if (isLocking) return 'Hold steady…';
    return 'Aim at the character';
  })();

  const guidanceActive = canLock || phase !== 'hunting';
  const characterOnScreen = rendererAvailable && canvasFrame?.visible === true && topDialogueFits;
  const showHeadHint =
    (phase === 'hunting' || phase === 'meeting') &&
    characterOnScreen &&
    Boolean(activeCharacter) &&
    sponsorBanner === null;
  const showSponsorCard = bannerCardWanted && (phase !== 'reveal' || characterOnScreen);
  const bubbleText = reveal ? null : showHeadHint ? stopCharacter?.hint ?? null : null;

  return (
    <div className="arCamera" role="dialog" aria-modal="true" aria-label="AR camera view">
      <video ref={videoRef} className="arCameraVideo" playsInline muted autoPlay />

      {activeCharacter && canvasFrame && cameraState === 'active' && (
        <ARSceneView
          characterType={renderCharacterType ?? activeCharacter.characterType}
          characterAsset={characterAsset}
          frame={canvasFrame}
          renderActive={true}
          mediaPlaying={(phase === 'reveal' || phase === 'meeting') && !videoPaused}
          mediaRestartToken={mediaCue}
          hint={bubbleText}
          speaker={showHeadHint ? stopCharacter?.name ?? null : null}
          label={revealHasCard ? (revealSpeaker ?? 'They') : null}
          bubbleExtra={reveal && !reveal.isFinal ? <RevealDetails result={reveal} /> : null}
          accent={characterMeta?.accent}
          sponsorBanner={sponsorBanner}
          showSponsorCard={showSponsorCard}
          onRendererStateChange={setRendererAvailable}
          onBubbleHeightChange={handleBubbleHeightChange}
        />
      )}

      {/* Top HUD */}
      <div className="arTopBar">
        <button type="button" className="arCloseBtn" onClick={onClose} aria-label="Close AR camera">
          <X size={20} />
        </button>

        <div className="arTargetChip">
          <div className="arTargetChipRow">
            {characterMeta && (
              <span className="arChipDot" style={{ background: characterMeta.accent }} />
            )}
            <span className="arTargetChipText">{stopCharacter?.name ?? 'No target'}</span>
          </div>
          <div className="arTargetChipMetaRow">
            <MapPin size={10} />
            <span>
              {placement
                ? `${formatDistance(placement.distanceMeters)} • ${
                    placement.isWithinAimCone
                      ? 'on target'
                      : `${Math.abs(Math.round(placement.relativeAzimuthDeg))}° off axis`
                  }`
                : 'locating…'}
            </span>
          </div>
        </div>

        <div className="arSensorChip" style={{ borderColor: sensorTint }}>
          <Radar size={13} />
          <span style={{ color: sensorTint }}>{sensorMode}</span>
        </div>
      </div>

      {/* Guidance banner */}
      <div className={`arGuidance${guidanceActive ? ' arGuidanceActive' : ''}`}>
        {guidanceActive ? <span className="arGuidanceIcon">◎</span> : <Navigation2 size={15} />}
        <span>{guidance}</span>
      </div>

      {/* Off-screen direction arrow */}
      {showEdgeArrow && (
        <div
          className={`arEdgeArrow ${turnRight ? 'arEdgeArrowRight' : 'arEdgeArrowLeft'}`}
          aria-hidden="true"
        >
          {turnRight ? <ChevronRight size={26} /> : <ChevronLeft size={26} />}
          <span>{Math.abs(Math.round(placement?.turnDeltaDeg ?? 0))}°</span>
          {Math.abs(placement?.tiltDeltaDeg ?? 0) > 20 &&
            (placement && placement.tiltDeltaDeg > 0 ? (
              <ArrowUp size={16} />
            ) : (
              <ArrowDown size={16} />
            ))}
        </div>
      )}

      {/* Focus reticle (hunting only) */}
      {phase === 'hunting' && (
        <div className="arReticleWrap" aria-hidden="true">
          <div
            className={`arReticle${canLock ? ' arReticleActive' : ''}${
              isLocking ? ' arReticleLocking' : ''
            }`}
          >
            <span className="arCorner arCornerTL" />
            <span className="arCorner arCornerTR" />
            <span className="arCorner arCornerBL" />
            <span className="arCorner arCornerBR" />
            <Navigation2 size={18} />
          </div>
          {isLocking && (
            <div className="arLockTrack">
              <div className="arLockFill" style={{ width: `${Math.round(lockRatio * 100)}%` }} />
            </div>
          )}
        </div>
      )}

      {/* Bottom HUD */}
      <div
        className="arBottom"
        style={keyboardInset > 0 ? { paddingBottom: 14 + keyboardInset } : undefined}
      >
        {activeCharacter && (
          <div className="arChips">
            <KeyInHand variant="chip" />
            {canPauseVideo && (
              <VideoPlaybackChip
                videoPaused={videoPaused}
                onToggle={() => setVideoPaused((paused) => !paused)}
              />
            )}
          </div>
        )}

        {phase === 'hunting' && stopCharacter && !showHeadHint && (
          <div className="arHintBar">
            <span className="arHintBarLabel">HINT TO THIS LOCATION</span>
            <p className="arHintBarText">{stopCharacter.hint}</p>
          </div>
        )}

        {phase === 'hunting' && stopCharacter && (
          <div className="arChips">
            <span className="arChip">
              <MapPin size={11} />
              {`within ${stopCharacter.radiusMeters}m to unlock`}
            </span>
            {stopCharacter.altitudeMeters > 0 && (
              <span className="arChip arChipAir">
                <ArrowUp size={11} />
                {stopCharacter.altitudeMeters}m above ground
              </span>
            )}
            {((stopCharacter.hintPenaltyPoints ?? 0) > 0 ||
              (stopCharacter.hintPenaltySeconds ?? 0) > 0) && (
              <button
                type="button"
                className="arChip arChipBtn arChipKey"
                onClick={() => void handleUnlockHint()}
                disabled={hintBusy}
              >
                {hintBusy
                  ? 'Unlocking hint…'
                  : `Hint (-${stopCharacter.hintPenaltyPoints ?? 0}p / +${stopCharacter.hintPenaltySeconds ?? 0}s)`}
              </button>
            )}
          </div>
        )}

        {hintPenaltyNotice && (
          <div className="arHintBar" role="status">
            <p className="arHintBarText">{hintPenaltyNotice}</p>
          </div>
        )}

        {phase === 'hunting' && stopCharacter && (
          <LocationStatus target={stopCharacter} variant="compact" />
        )}

        {phase === 'meeting' && activeCharacter && (
          <MeetingPanel
            character={activeCharacter}
            canPauseVideo={canPauseVideo}
            onReplayVideo={handleReplayVideo}
            onComplete={onMeetingComplete}
          />
        )}

        {phase === 'key' && activeCharacter && (
          <KeyGatePanel
            characterName={activeCharacter.name}
            keyInput={keyInput}
            onKeyInputChange={(value) => {
              setKeyInput(value);
              if (keyError) setKeyError(null);
            }}
            keyError={keyError}
            presenting={presenting}
            onSubmit={() => void handlePresentKey()}
          />
        )}

        {phase === 'qr' && stopCharacter && stopCharacter.qrExpectedValue && (
          <div className="arQuizPanel">
            <CameraQRPuzzleBody
              puzzle={{
                type: 'camera_qr',
                targetLandmarkName: stopCharacter.name,
                qrExpectedValue: stopCharacter.qrExpectedValue,
                hintPhrase: stopCharacter.hint || 'Scan the code placed at this location.',
                funFact: '',
              }}
              onSolved={(value) => void handleQrSolved(value)}
              submitted={false}
            />
            {qrError && (
              <p className="arKeyError" role="alert">
                {qrError}
              </p>
            )}
          </div>
        )}

        {phase === 'photo' && stopCharacter && (
          <div className="arQuizPanel">
            <span className="arKeyPanelLabel">
              <Camera size={12} /> Photo proof required
            </span>
            <p className="arQuizPrompt">
              {stopCharacter.photoPrompt ||
                `Take a photo at ${stopCharacter.name} for the organizer to verify.`}
            </p>
            <input
              className="arQuizInput"
              value={photoNote}
              onChange={(e) => setPhotoNote(e.target.value)}
              placeholder="Optional team note…"
              disabled={photoUploading}
            />
            <label
              className="btnAmber"
              style={{ justifyContent: 'center', cursor: photoUploading ? 'wait' : 'pointer' }}
            >
              <Camera size={16} />
              {photoUploading ? 'Uploading photo…' : 'Take or choose photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                style={{ display: 'none' }}
                disabled={photoUploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handlePhotoUpload(file);
                }}
              />
            </label>
            {photoStatus && (
              <p className="arHintBarText" role="status" style={{ color: 'var(--green)' }}>
                {photoStatus}
              </p>
            )}
            {photoError && (
              <p className="arKeyError" role="alert">
                {photoError}
              </p>
            )}
          </div>
        )}

        {phase === 'quiz' && stopCharacter && quizQuestions.length > 0 && (
          <QuizGatePanel
            stopId={stopCharacter.id}
            stopName={stopCharacter.name}
            questions={quizQuestions}
            onAllPassed={handleQuizAllPassed}
          />
        )}

        {phase === 'reveal' && reveal && (
          <RevealOverlay
            reveal={reveal}
            characterOnScreen={characterOnScreen}
            revealHasCard={revealHasCard}
            revealSpeaker={revealSpeaker}
            accent={characterMeta?.accent}
            sponsorBanner={sponsorBanner}
            canPauseVideo={canPauseVideo}
            onReplayVideo={handleReplayVideo}
            onContinue={handleRevealContinue}
          />
        )}
      </div>

      {/* Camera failure gate */}
      {cameraState === 'error' && phase === 'hunting' && (
        <div className="arErrorCard" role="alert">
          <Camera size={30} />
          <h3>Camera unavailable</h3>
          <p>{cameraError}</p>
          <p className="arErrorHint">
            Sighting the character and presenting the key both happen on this frame — allow camera
            access and try again, or skip the sighting and type the key here.
          </p>
          <div className="arErrorActions">
            <button type="button" className="btnPrimary" onClick={() => void startCamera()}>
              Try again
            </button>
            <button
              type="button"
              className="btnGhost"
              onClick={handleSighted}
              title="Fallback for devices without a camera"
            >
              No camera here — go to the key form
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
