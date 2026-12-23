'use client';

import { ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import type { DiscoverResult } from '../../context/HuntContext';
import type { SponsorBanner } from '../../services/sponsorBanners';
import { encodePublicPath } from '../../services/sponsorBanners';

/**
 * The character's hand-off card (next location, key received, next clue),
 * shared by the overhead AR bubble and the docked bottom reveal card.
 */
export function RevealDetails({ result }: { result: DiscoverResult }) {
  const next = result.nextCharacter;
  return (
    <div className="arBubbleExtra">
      {next?.name && (
        <div className="arBubbleMeta">
          <span className="arBubbleMetaLabel">Next location</span>
          <p className="arBubbleMetaText">{next.name}</p>
        </div>
      )}
      {next?.key && (
        <div className="arBubbleKeyRow">
          <span className="arBubbleMetaLabel">Key received</span>
          <span className="keyChip mono">{next.key}</span>
        </div>
      )}
      {next?.hint && (
        <div className="arBubbleMeta">
          <span className="arBubbleMetaLabel">Hint for your next location</span>
          <p className="arBubbleMetaText">{next.hint}</p>
        </div>
      )}
    </div>
  );
}

interface VideoPlaybackChipProps {
  videoPaused: boolean;
  onToggle: () => void;
}

/**
 * Pause / resume chip for video cutout characters, rendered in the AR bottom
 * chip row alongside `KeyInHand` during the meeting greeting and reveals.
 */
export function VideoPlaybackChip({ videoPaused, onToggle }: VideoPlaybackChipProps) {
  return (
    <button
      type="button"
      className={`arChip arChipBtn${videoPaused ? ' arChipBtnPaused' : ''}`}
      onClick={onToggle}
      aria-pressed={videoPaused}
      title={videoPaused ? 'Play this character\u2019s video' : 'Pause this character\u2019s video'}
    >
      {videoPaused ? <Play size={11} /> : <Pause size={11} />}
      {videoPaused ? 'Play video' : 'Pause video'}
    </button>
  );
}

interface RevealOverlayProps {
  reveal: DiscoverResult;
  characterOnScreen: boolean;
  revealHasCard: boolean;
  revealSpeaker: string | null;
  accent?: string;
  /** Optional sponsor banner shown inside the docked card when the overhead bubble cannot render. */
  sponsorBanner?: SponsorBanner | null;
  canPauseVideo: boolean;
  onReplayVideo: () => void;
  onContinue: () => void;
}

/**
 * Docked reveal controls shown after a stop is cleared: renders the hand-over
 * card (and sponsor slot fallback) in the bottom HUD whenever the character or
 * WebGL bubble is off-screen, plus Replay Video and Continue / Finish Hunt.
 */
export function RevealOverlay({
  reveal,
  characterOnScreen,
  revealHasCard,
  revealSpeaker,
  accent,
  sponsorBanner = null,
  canPauseVideo,
  onReplayVideo,
  onContinue,
}: RevealOverlayProps) {
  return (
    <>
      {!characterOnScreen && revealHasCard && (
        <div className="arRevealDock">
          {sponsorBanner && (
            <img
              className="arSponsorCardBanner"
              src={encodePublicPath(sponsorBanner.src)}
              alt={sponsorBanner.alt}
              style={{ borderRadius: '10px 10px 0 0', marginBottom: 8 }}
            />
          )}
          <div className="arBubbleHeader">
            <span className="arBubbleDot" style={{ background: accent }} />
            <span className="arBubbleSpeaker" style={{ color: accent }}>
              {revealSpeaker ?? 'They'}
            </span>
          </div>
          <RevealDetails result={reveal} />
        </div>
      )}
      <div className="arRevealActions">
        {canPauseVideo && (
          <button
            type="button"
            className="arRevealBtn arRevealReplay"
            onClick={onReplayVideo}
          >
            <RotateCcw size={15} />
            Replay video
          </button>
        )}
        <button
          type="button"
          className="arRevealBtn arRevealContinue"
          onClick={onContinue}
        >
          {reveal.isFinal ? 'Finish hunt' : 'Continue'}
          <ChevronRight size={16} />
        </button>
      </div>
    </>
  );
}
