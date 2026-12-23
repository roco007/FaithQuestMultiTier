'use client';

import { useEffect, useMemo, useRef, useState, Suspense, type ChangeEvent, type DragEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Plus, ChevronUp, ChevronDown, Trash2, Pencil, Rocket, Share2, Wand2, Copy, Link2, Download, Upload, Sparkles, LogIn, GripVertical, Eye, AlertTriangle } from 'lucide-react';
import { useHunt } from '../../context/HuntContext';
import { useGame } from '../../context/GameContext';
import { useAuth } from '../../context/AuthContext';
import type { HuntCharacter, HuntGame, HuntGameDraft } from '../../types/hunt';
import type { CharacterAsset } from '../../services/characterAssets';
import { loadCharacterAssets } from '../../services/characterAssets';
import { CharacterEditorModal } from '../../components/CharacterEditorModal';
import { StopPreviewModal } from '../../components/StopPreviewModal';
import { Modal } from '../../components/Modal';
import { buildGameJoinUrl, buildGameShareMessage, currentOrigin, getShareSubject } from '../../services/shareGame';
import { ShareLink } from '../../components/ShareLink';
import { HuntPlayersPanel } from '../../components/HuntPlayersPanel';
import { downloadHuntGame, parseHuntGameJson, buildHuntOrder, type ImportedHunt } from '../../services/huntFile';
import { STARTER_HUNT_TEMPLATES, loadStarterTemplate } from '../../services/huntTemplates';
import { normalizeHexColor, safeLogoUrl } from '../../utils/branding';
import { isApiConfigured } from '../../lib/api/client';
import { huntsApi } from '../../lib/api/hunts.api';
import { localGameRepository } from '../../services/gameRepository';
import { reorderStopsRemotely, serverIdFor } from '../../services/remoteGameRepository';
import { triggerHaptic } from '../../utils/sound';

/** True when `next` contains the exact same stop IDs as `prev` (pure reorder). */
function hasSameStopSet(prev: HuntCharacter[], next: HuntCharacter[]): boolean {
  if (prev.length !== next.length) return false;
  const ids = new Set(prev.map((ch) => ch.id));
  return next.every((ch) => ids.has(ch.id));
}

interface DestructiveWarningState {
  addedCount: number;
  removedCount: number;
  totalJoined: number;
  playingNow: number;
  inProgress: number;
  completed: number;
}

/** Character-type emoji, for the location list. */
const GLYPHS: Record<HuntCharacter['characterType'], string> = {
  guardian: '🛡',
  angel: '👼',
  monk: '📿',
  flame: '🔥',
  oracle: '🔮',
};

/**
 * One line describing what is being shared, shown under the hunt's title in
 * the share sheet. Deliberately short: these apps already prefix the message
 * with their own "shared a link" chrome, and the hunt number plus a place count
 * is what a recipient needs to recognise the invite before opening it.
 */
function shareSummary(game: HuntGame): string {
  const places = game.characters.length;
  const brand = game.brandName?.trim() || (game.hidePlatformWatermark ? '' : 'FaithQuest');
  const onBrand = brand ? ` on ${brand}` : '';
  return `Join hunt ${game.id}${onBrand} — ${places} location${places === 1 ? '' : 's'}, your own shuffled route.`;
}

/** Game-creator editor: metadata + an ordered list of locations, each carrying
 *  its own hint, character, questions and key. Publishing assigns the hunt
 *  number players join with.
 *
 *  `useSearchParams` opts the page into client-side rendering, so Next requires a
 *  Suspense boundary around it to prerender the shell — see the wrapper below. */
function CreatorEditor() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const id = searchParams.get('id');
  const { createdGames, createGame } = useHunt();
  const { userLocation } = useGame();

  const existing = useMemo(
    () => (id ? (createdGames.find((g) => g.id === id) ?? null) : null),
    [id, createdGames]
  );

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [creatorName, setCreatorName] = useState('');
  const [endAnnouncement, setEndAnnouncement] = useState(
    'Congratulations, seeker! You have found the treasure. The hunt is complete!'
  );
  /**
   * The character shown with the end-of-hunt announcement: chosen next to it in
   * Game Details, required before publishing (see `normaliseGame`).
   */
  const [endCharacterAssetId, setEndCharacterAssetId] = useState<string | null>(null);
  /** White-label branding fields (optional). */
  const [brandName, setBrandName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('');
  const [hidePlatformWatermark, setHidePlatformWatermark] = useState(false);
  const [loadingTemplateId, setLoadingTemplateId] = useState<string | null>(null);
  /** Camera roster for the end-of-hunt character picker (deployment-owned). */
  const [endCharacterAssets, setEndCharacterAssets] = useState<CharacterAsset[]>([]);
  const [characters, setCharacters] = useState<HuntCharacter[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [reordering, setReordering] = useState(false);
  const [reorderStatus, setReorderStatus] = useState<string | null>(null);
  const [destructiveWarning, setDestructiveWarning] = useState<DestructiveWarningState | null>(null);
  const [publishedGame, setPublishedGame] = useState<HuntGame | null>(null);
  /** Hunt loaded from an uploaded JSON file; feeds the draft's hunt number. */
  const [importedGame, setImportedGame] = useState<ImportedHunt | null>(null);
  /** Success feedback for the JSON import (failures go to `error`). */
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!existing) return;
    setTitle(existing.title);
    setDescription(existing.description);
    setCreatorName(existing.creatorName);
    setEndAnnouncement(existing.endAnnouncement);
    setEndCharacterAssetId(existing.endCharacterAssetId ?? null);
    setBrandName(existing.brandName ?? '');
    setLogoUrl(existing.logoUrl ?? '');
    setPrimaryColor(existing.primaryColor ?? '');
    setHidePlatformWatermark(Boolean(existing.hidePlatformWatermark));
    setCharacters([...existing.characters]);
  }, [existing]);

  // The camera roster is deployment-owned; cached for the session. Needed by the
  // end-of-hunt character picker in Game Details (the location editor loads its
  // own copy when it opens).
  useEffect(() => {
    let active = true;
    loadCharacterAssets()
      .then(assets => {
        if (active) setEndCharacterAssets(assets);
      })
      .catch(loadError => {
        console.warn('Could not load camera character roster:', loadError);
        if (active) setEndCharacterAssets([]);
      });
    return () => {
      active = false;
    };
  }, []);

  /** Renumbers `order` to be a dense 1-based sequence after any edit. */
  const renumber = (list: HuntCharacter[]) => list.map((ch, i) => ({ ...ch, order: i + 1 }));

  /**
   * The row holding the treasure tick, or -1 when the creator has ticked none.
   * An untagged hunt is shuffled whole on every publish, so no row in the
   * authored list is "the end" — the deal decides that, and the share sheet
   * shows the order just dealt (see `dealPublishedRoute`).
   */
  const treasureIndex = useMemo(
    () => characters.findIndex(character => character.isTreasure || character.isCongratulations),
    [characters]
  );

  const handleSaveCharacter = (character: HuntCharacter) => {
    setCharacters((prev) => {
      if (editingIndex !== null && prev[editingIndex]) {
        const next = [...prev];
        next[editingIndex] = { ...character, order: editingIndex + 1 };
        return next;
      }
      return [...prev, { ...character, order: prev.length + 1 }];
    });
    setEditorOpen(false);
    setEditingIndex(null);
  };

  /**
   * Persists a pure reorder without resetting player progress: calls
   * `PATCH /api/v1/hunts/:huntId/stops/order` when editing a synced hunt whose
   * stop set is unchanged, and mirrors the order into the local cache.
   */
  const persistReorder = async (nextRaw: HuntCharacter[]) => {
    const next = renumber(nextRaw);
    setCharacters(next);
    if (!existing) return;

    if (!hasSameStopSet(existing.characters, next)) {
      setReorderStatus('Order updated in draft — press Save Changes to apply.');
      return;
    }

    if (isApiConfigured() && existing.shareCode) {
      setReordering(true);
      setReorderStatus('Saving stop order…');
      try {
        const dto = await reorderStopsRemotely({ ...existing, characters: next });
        if (dto) {
          await localGameRepository.saveGame({
            ...existing,
            characters: next,
            updatedAt: dto.updatedAt,
          });
          setReorderStatus('Stop order saved — participant progress and stop IDs preserved.');
        } else {
          await localGameRepository.saveGame({ ...existing, characters: next });
          setReorderStatus('Order updated locally — press Save Changes to sync.');
        }
      } catch {
        setReorderStatus('Could not sync stop order right now — kept locally.');
      } finally {
        setReordering(false);
      }
      return;
    }

    await localGameRepository.saveGame({ ...existing, characters: next });
    setReorderStatus('Stop order saved on this device.');
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= characters.length) return;
    triggerHaptic('light');
    const next = [...characters];
    [next[index], next[target]] = [next[target], next[index]];
    void persistReorder(next);
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>, index: number) => {
    setDragIndex(index);
    setDragOverIndex(index);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, index: number) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>, index: number) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null) && dragOverIndex === index) {
      setDragOverIndex(null);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, targetIndex: number) => {
    event.preventDefault();
    const rawFrom = dragIndex ?? Number(event.dataTransfer.getData('text/plain'));
    setDragIndex(null);
    setDragOverIndex(null);
    if (!Number.isInteger(rawFrom) || rawFrom < 0 || rawFrom >= characters.length) return;
    if (rawFrom === targetIndex) return;
    triggerHaptic('light');
    const next = [...characters];
    const [moved] = next.splice(rawFrom, 1);
    next.splice(targetIndex, 0, moved);
    void persistReorder(next);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleDeleteCharacter = (index: number) => {
    const character = characters[index];
    if (!window.confirm(`Remove "${character.name}" from the route?`)) return;
    triggerHaptic('warning');
    setCharacters((prev) => renumber(prev.filter((_, i) => i !== index)));
  };

  /**
   * Loads a hunt exported as JSON (see services/huntFile) straight into the
   * editor — details, locations, discovery keys and sponsor choices all come
   * from the file — so the creator can tweak or append locations and publish.
   * The file's hunt number flows into the draft: publishing keeps it when free
   * (so the same file works on any device) or replaces the local copy when a
   * game with that number already exists here.
   */
  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // Allow re-selecting the same file after a fix.
    if (!file) return;
    try {
      const imported = parseHuntGameJson(await file.text());
      setTitle(imported.title);
      setDescription(imported.description);
      setCreatorName(imported.creatorName);
      setEndAnnouncement(imported.endAnnouncement);
      setEndCharacterAssetId(imported.endCharacterAssetId ?? null);
      setBrandName(imported.brandName ?? '');
      setLogoUrl(imported.logoUrl ?? '');
      setPrimaryColor(imported.primaryColor ?? '');
      setHidePlatformWatermark(Boolean(imported.hidePlatformWatermark));
      setCharacters(imported.characters);
      setImportedGame(imported);
      setError(null);
      const replacesLocal = Boolean(imported.id && createdGames.some((g) => g.id === imported.id));
      setNotice(
        replacesLocal
          ? `Loaded "${imported.title}" from ${file.name}. Hunt number ${imported.id} already exists on this device — publishing will replace that copy.`
          : `Loaded "${imported.title}" from ${file.name} — ${imported.characters.length} location${imported.characters.length === 1 ? '' : 's'}. Review the locations, make any edits, then publish.`
      );
      triggerHaptic('success');
    } catch (err) {
      setNotice(null);
      setError(err instanceof Error ? err.message : 'Could not read that file.');
      triggerHaptic('error');
    }
  };

  const handleLoadTemplate = async (templateId: string, label: string) => {
    if (loadingTemplateId) return;
    setLoadingTemplateId(templateId);
    try {
      const tpl = await loadStarterTemplate(templateId);
      setTitle(tpl.title);
      setDescription(tpl.description);
      setCreatorName(tpl.creatorName);
      setEndAnnouncement(tpl.endAnnouncement);
      setEndCharacterAssetId(tpl.endCharacterAssetId ?? null);
      setBrandName(tpl.brandName ?? '');
      setLogoUrl(tpl.logoUrl ?? '');
      setPrimaryColor(tpl.primaryColor ?? '');
      setHidePlatformWatermark(Boolean(tpl.hidePlatformWatermark));
      setCharacters(tpl.characters);
      setImportedGame(null);
      setError(null);
      setNotice(
        `Loaded "${label}" starter template — ${tpl.characters.length} stops. Update map pins, branding, and clues to match your venue, then publish.`
      );
      triggerHaptic('success');
    } catch (err) {
      setNotice(null);
      setError(err instanceof Error ? err.message : 'Could not load that template.');
      triggerHaptic('error');
    } finally {
      setLoadingTemplateId(null);
    }
  };

  const executePublish = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    setDestructiveWarning(null);
    try {
      const draft: HuntGameDraft = {
        // Edit mode keeps its number; an imported file keeps the number it
        // carries (free → adopted, taken → replaces the local copy via the
        // repository's upsert); a brand-new hunt gets the next free number.
        id: existing?.id ?? importedGame?.id,
        createdAt: importedGame?.createdAt,
        title,
        description,
        creatorName,
        endAnnouncement,
        endCharacterAssetId,
        brandName: brandName.trim() || null,
        logoUrl: safeLogoUrl(logoUrl),
        primaryColor: normalizeHexColor(primaryColor),
        hidePlatformWatermark,
        characters,
      };
      triggerHaptic('success');
      const game = await createGame(draft);
      setPublishedGame(game);
      setReorderStatus(null);
      // First publish: claim the edit URL so another Save updates this hunt
      // instead of allocating a duplicate number. The JSON file is exported
      // on demand from the share sheet's "Download JSON" button — never
      // automatically.
      if (!existing) {
        router.replace(`/creator?id=${game.id}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the game.');
      triggerHaptic('error');
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (saving) return;
    if (!title.trim()) {
      setError('Give your game a title.');
      return;
    }
    if (characters.length === 0) {
      setError('Place at least one location on the map.');
      return;
    }
    if (!endAnnouncement.trim()) {
      setError('Write the end-of-hunt announcement.');
      return;
    }
    if (!endCharacterAssetId) {
      setError('Choose the end-of-hunt character: the character shown with the announcement.');
      return;
    }
    if (logoUrl.trim() && !safeLogoUrl(logoUrl)) {
      setError('Logo URL must start with https://, http://, or /');
      return;
    }
    if (primaryColor.trim() && !normalizeHexColor(primaryColor)) {
      setError('Brand accent colour must be a 6-digit hex code like #0ea5e9.');
      return;
    }

    // Warn before replacing stops on a published hunt with active/joined players
    // (PATCH /hunts/:id with `stops` clears checkpoints and resets live rounds).
    if (existing && existing.shareCode && isApiConfigured()) {
      const prevIds = new Set(existing.characters.map((ch) => ch.id));
      const nextIds = new Set(characters.map((ch) => ch.id));
      const addedCount = characters.filter((ch) => !prevIds.has(ch.id)).length;
      const removedCount = existing.characters.filter((ch) => !nextIds.has(ch.id)).length;

      if (addedCount > 0 || removedCount > 0) {
        try {
          const serverId = await serverIdFor(existing.id);
          const report = await huntsApi.players(serverId, { page: 1, limit: 1 });
          const { totalJoined, playingNow, inProgress, completed } = report.summary;
          if (playingNow > 0 || inProgress > 0 || totalJoined > 0) {
            setDestructiveWarning({
              addedCount,
              removedCount,
              totalJoined,
              playingNow,
              inProgress,
              completed,
            });
            triggerHaptic('warning');
            return;
          }
        } catch (err) {
          console.warn('[creator] could not check live players before save:', err);
        }
      }
    }

    await executePublish();
  };

  /**
   * The join link is copied from the share sheet in the publish panel, which
   * also hands it to WhatsApp, Messages, Facebook, X and Email directly -
   * there is no separate "Copy invite link" button any more.
   */

  /** Invite link shown in the publish sheet, carrying the share code. */
  const joinUrl = publishedGame ? buildGameJoinUrl(publishedGame, currentOrigin()) : '';
  const inviteUrl = joinUrl;

  const handleCopyShare = async () => {
    if (!publishedGame) return;
    try {
      await navigator.clipboard.writeText(
        buildGameShareMessage(publishedGame, currentOrigin(), inviteUrl)
      );
      void triggerHaptic('success');
    } catch {
      // Clipboard can be blocked; the share text stays selectable on screen.
      setError('Copy was blocked by the browser — select the code manually.');
    }
  };

  const { status: authStatus } = useAuth();

  /* ---------------------------------------------------------------------
   * Creating a game needs an account; joining one does not.
   *
   * The editor is gated before it renders rather than at save time, so no
   * half-written hunt can be typed into a form whose write would be refused
   * (the same rule is enforced again inside `HuntContext.createGame`). Still
   * loading is its own state — flashing a "sign in" wall for the tick before
   * the session resolves would be wrong.
   * ------------------------------------------------------------------- */
  if (authStatus === 'loading') {
    return (
      <div className="page">
        <div className="card emptyState">Checking your session…</div>
      </div>
    );
  }

  if (authStatus !== 'authenticated') {
    return (
      <div className="page">
        <div className="pageHeader">
          <div className="pageHeaderRow">
            <div className="pageHeaderIcon" style={{ color: 'var(--amber)' }}>
              <Wand2 size={26} />
            </div>
            <div>
              <h1 className="pageTitle">Create Game</h1>
              <p className="pageSubtitle">
                Author a hunt by placing locations along a real-world route.
              </p>
            </div>
          </div>
        </div>

        <div className="card emptyState">
          <div className="emptyTitle">Sign in to create a hunt</div>
          <p style={{ maxWidth: 460, margin: '0 auto 18px' }}>
            Building and saving a hunt of your own needs an account, so your work can be tied to
            you and shared with players. <strong>Playing does not</strong> — players joining a
            hunt just pick a team name or username, no sign-up required.
          </p>
          <div className="shareActions" style={{ justifyContent: 'center' }}>
            <Link href="/profile" className="btnPrimary">
              <LogIn size={16} />
              Sign in or register
            </Link>
            <Link href="/games" className="btnGhost">
              Join a hunt instead
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="pageHeader">
        <div className="pageHeaderRow">
          <div className="pageHeaderIcon" style={{ color: 'var(--amber)' }}>
            <Wand2 size={26} />
          </div>
          <div>
            <h1 className="pageTitle">{existing ? 'Edit Game' : 'Create Game'}</h1>
            <p className="pageSubtitle">
              {existing
                ? `Editing ${existing.id}. Changes apply to future joins.`
                : 'Author a hunt by placing locations along a real-world route. Players walk them in the order their own route deals.'}
            </p>
          </div>
        </div>
      </div>

      {error && <div className="banner bannerWarn">{error}</div>}
      {notice && <div className="banner bannerInfo">{notice}</div>}

      {!existing && (
        <div className="card formCard" style={{ marginBottom: 16 }}>
          <div className="sectionHeader" style={{ margin: '0 0 8px' }}>
            <h2 className="sectionLabel" style={{ marginBottom: 0 }}>
              Starter Templates
            </h2>
            <span className="fieldHelp" style={{ margin: 0 }}>
              One-click presets for any vertical
            </span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: 10,
            }}
          >
            {STARTER_HUNT_TEMPLATES.map((tpl) => {
              const busy = loadingTemplateId === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  className="card"
                  disabled={loadingTemplateId !== null}
                  onClick={() => handleLoadTemplate(tpl.id, tpl.label)}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderColor: `${tpl.accentColor}66`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    cursor: busy ? 'wait' : 'pointer',
                  }}
                >
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.08em',
                      color: tpl.accentColor,
                    }}
                  >
                    {tpl.vertical}
                  </span>
                  <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
                    {busy ? 'Loading…' : tpl.label}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.35 }}>
                    {tpl.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="card formCard">
        <div className="sectionHeader" style={{ margin: '0 0 6px' }}>
          <h2 className="sectionLabel" style={{ marginBottom: 0 }}>
            Game Details
          </h2>
          {!existing && (
            <button
              type="button"
              className="btnGhost"
              onClick={() => fileInputRef.current?.click()}
              title="Load a hunt exported as JSON"
            >
              <Upload size={15} />
              Import JSON
            </button>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={handleImportFile}
        />
        <div className="field">
          <label className="fieldLabel" htmlFor="game-title">
            Game Title *
          </label>
          <input
            id="game-title"
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Sanctuary of the Seven Wells"
          />
        </div>
        <div className="field">
          <label className="fieldLabel" htmlFor="game-desc">
            Description
          </label>
          <textarea
            id="game-desc"
            className="textarea"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A walking pilgrimage through the old quarter, following the guardians of the seven wells."
          />
        </div>
        <div className="formRow">
          <div className="field">
            <label className="fieldLabel" htmlFor="game-creator">
              Creator Name
            </label>
            <input
              id="game-creator"
              className="input"
              value={creatorName}
              onChange={(e) => setCreatorName(e.target.value)}
              placeholder="Youth Ministry"
            />
          </div>
          <div className="field">
            <label className="fieldLabel" htmlFor="game-end">
              End-of-Hunt Announcement *
            </label>
            <input
              id="game-end"
              className="input"
              value={endAnnouncement}
              onChange={(e) => setEndAnnouncement(e.target.value)}
            />
          </div>
        </div>
        {/* The congratulations screen is the announcement plus the character
            shown with it, so the character is chosen right beside it. */}
        <div className="field">
          <label className="fieldLabel" htmlFor="game-end-character">
            End-of-Hunt Character *
          </label>
          <select
            id="game-end-character"
            className="input"
            value={endCharacterAssetId ?? ''}
            onChange={(e) => setEndCharacterAssetId(e.target.value || null)}
          >
            <option value="">Choose the character shown at the end…</option>
            {endCharacterAssets.map(asset => (
              <option key={asset.id} value={asset.id}>
                {asset.name}
              </option>
            ))}
            {/* Keep a saved choice selectable while the manifest loads or fails. */}
            {endCharacterAssetId && !endCharacterAssets.some(asset => asset.id === endCharacterAssetId) && (
              <option value={endCharacterAssetId}>
                Saved camera character ({endCharacterAssetId})
              </option>
            )}
          </select>
          <p className="fieldHelp">
            Shown together with the announcement when a team clears the treasure location —
            the hunt needs both a message and a character to celebrate with.
          </p>
        </div>
      </div>

      <div className="card formCard" style={{ marginTop: 16 }}>
        <div className="sectionHeader" style={{ margin: '0 0 6px' }}>
          <h2 className="sectionLabel" style={{ marginBottom: 0 }}>
            Branding (White-Label)
          </h2>
          <span className="fieldHelp" style={{ margin: 0 }}>
            Optional — themes /g/[code] invite cards and play screen
          </span>
        </div>
        <div className="formRow">
          <div className="field">
            <label className="fieldLabel" htmlFor="brand-name">
              Organisation / Brand Name
            </label>
            <input
              id="brand-name"
              className="input"
              maxLength={80}
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              placeholder="City Heritage Board"
            />
          </div>
          <div className="field">
            <label className="fieldLabel" htmlFor="brand-logo">
              Logo URL
            </label>
            <input
              id="brand-logo"
              className="input"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://example.org/logo.png"
            />
          </div>
        </div>
        <div className="formRow">
          <div className="field">
            <label className="fieldLabel" htmlFor="brand-color">
              Primary Accent Colour
            </label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="color"
                aria-label="Pick brand accent colour"
                value={normalizeHexColor(primaryColor) ?? '#38bdf8'}
                onChange={(e) => setPrimaryColor(e.target.value)}
                style={{
                  width: 44,
                  height: 38,
                  padding: 2,
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-2)',
                  cursor: 'pointer',
                }}
              />
              <input
                id="brand-color"
                className="input mono"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                placeholder="#38bdf8"
              />
              {primaryColor && (
                <button
                  type="button"
                  className="btnGhost"
                  onClick={() => setPrimaryColor('')}
                  title="Reset to default colour"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
          <div className="field" style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 8 }}>
            <label
              htmlFor="brand-hide-watermark"
              style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}
            >
              <input
                id="brand-hide-watermark"
                type="checkbox"
                checked={hidePlatformWatermark}
                onChange={(e) => setHidePlatformWatermark(e.target.checked)}
              />
              Hide FaithQuest watermark on invite &amp; play screens
            </label>
          </div>
        </div>
      </div>

      <div className="sectionHeader">
        <h2 className="sectionLabel" style={{ marginBottom: 0 }}>
          Location Route ({characters.length})
        </h2>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {characters.length > 0 && (
            <button
              type="button"
              className="btnGhost"
              onClick={() => {
                setPreviewIndex(0);
                setPreviewOpen(true);
              }}
            >
              <Eye size={15} />
              Preview as Player
            </button>
          )}
          <button
            type="button"
            className="btnGhost"
            onClick={() => {
              setEditingIndex(null);
              setEditorOpen(true);
            }}
          >
            <Plus size={15} />
            Add Location
          </button>
        </div>
      </div>

      {/* Say which order a publish will deal, so the end of the hunt is never a
          surprise: a tagged treasure is held back for last, an untagged hunt is
          shuffled whole. */}
      {characters.length > 0 && (
        <p className="fieldHelp" style={{ margin: '0 0 10px' }}>
          {treasureIndex >= 0 ? (
            <>
              <strong>{characters[treasureIndex]?.name}</strong> is the treasure: it is held back
              and dealt last, and every other location is shuffled.
            </>
          ) : (
            <>
              No location is ticked as the treasure, so the <strong>whole list</strong> is shuffled
              and the hunt ends at the last location of whatever order the publish deals. Tick
              &ldquo;This is the treasure location&rdquo; to fix the ending yourself.
            </>
          )}{' '}
          {existing
            ? 'Drag stops to reorder without resetting live player progress.'
            : 'Drag stops to reorder your route.'}
        </p>
      )}
      {reorderStatus && (
        <div
          className="banner bannerInfo"
          style={{ margin: '0 0 10px', opacity: reordering ? 0.85 : 1 }}
        >
          {reorderStatus}
        </div>
      )}

      {characters.length === 0 ? (
        <div className="card emptyState">
          <div className="emptyTitle">No locations placed yet</div>
          <p style={{ fontSize: 13, marginBottom: 14 }}>
            Add your first location — its hint, the character that appears there, its questions
            and the key that opens them — then click the map to pin it.
          </p>
          <button
            type="button"
            className="btnPrimary"
            onClick={() => {
              setEditingIndex(null);
              setEditorOpen(true);
            }}
          >
            <Plus size={15} />
            Add Location
          </button>
        </div>
      ) : (
        <div className="charList">
          {characters.map((character, index) => (
            <div
              key={character.id}
              draggable={characters.length > 1 && !reordering}
              onDragStart={(e) => handleDragStart(e, index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDragLeave={(e) => handleDragLeave(e, index)}
              onDrop={(e) => handleDrop(e, index)}
              onDragEnd={handleDragEnd}
              className={`card charRow${
                dragIndex === index ? ' charRowDragging' : ''
              }${
                dragOverIndex === index && dragIndex !== null && dragIndex !== index
                  ? ' charRowDragOver'
                  : ''
              }`}
            >
              {characters.length > 1 && (
                <span
                  className="charDragHandle"
                  title="Drag to reorder"
                  aria-hidden="true"
                >
                  <GripVertical size={15} />
                </span>
              )}
              <span className="charOrder">{index + 1}</span>
              <span className="charGlyph" aria-hidden="true">
                {GLYPHS[character.characterType]}
              </span>
              <div className="charInfo">
                <div className="charName">
                  <span className="charNameText">{character.name}</span>
                  {character.key && (
                    <span
                      className="keyChip mono"
                      title="The key that unlocks this location's questions — handed to each team one stop early (at the start for their first location)"
                    >
                      {character.key}
                    </span>
                  )}
                  {character.characterAssetId && (
                    <span className="pill" title="Custom camera roster character">
                      Character
                    </span>
                  )}
                  {(character.questions?.length ?? 0) > 0 && (
                    <span className="pill" title="Questions asked at this location">
                      {character.questions!.length} question
                      {character.questions!.length === 1 ? '' : 's'}
                    </span>
                  )}
                  {index === treasureIndex && (
                    <span
                      className="pill"
                      title="Treasure location — never shuffled, so every team's route finishes here"
                    >
                      🎁 Treasure
                    </span>
                  )}
                </div>
                <div className="charMeta">
                  {character.hint || 'No hint yet'} · {character.radiusMeters}m radius ·{' '}
                  {character.latitude.toFixed(4)}, {character.longitude.toFixed(4)}
                </div>
              </div>
              <div className="charActions">
                <button
                  type="button"
                  className="iconBtn"
                  aria-label={`Preview ${character.name} as player`}
                  title="Preview as player"
                  onClick={() => {
                    setPreviewIndex(index);
                    setPreviewOpen(true);
                  }}
                >
                  <Eye size={15} />
                </button>
                <button
                  type="button"
                  className="iconBtn"
                  aria-label="Move earlier"
                  disabled={index === 0 || reordering}
                  onClick={() => handleMove(index, -1)}
                >
                  <ChevronUp size={15} />
                </button>
                <button
                  type="button"
                  className="iconBtn"
                  aria-label="Move later"
                  disabled={index === characters.length - 1 || reordering}
                  onClick={() => handleMove(index, 1)}
                >
                  <ChevronDown size={15} />
                </button>
                <button
                  type="button"
                  className="iconBtn"
                  aria-label="Edit location"
                  onClick={() => {
                    setEditingIndex(index);
                    setEditorOpen(true);
                  }}
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  className="iconBtn iconBtnDanger"
                  aria-label="Remove location"
                  onClick={() => handleDeleteCharacter(index)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="publishBar">
        <button type="button" className="btnAmber" onClick={handlePublish} disabled={saving}>
          <Rocket size={16} />
          {saving ? 'Publishing…' : existing ? 'Save Changes' : 'Publish Hunt'}
        </button>
      </div>

      {/* Location editor — reuses the player's position as the map centre. */}
      <CharacterEditorModal
        open={editorOpen}
        initial={editingIndex !== null ? characters[editingIndex] ?? null : null}
        defaultLatitude={userLocation?.latitude ?? 37.774929}
        defaultLongitude={userLocation?.longitude ?? -122.419416}
        currentLocation={userLocation}
        onClose={() => {
          setEditorOpen(false);
          setEditingIndex(null);
        }}
        onSave={handleSaveCharacter}
      />

      {/* Compact "Preview as Player" modal for any stop. */}
      <StopPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        characters={characters}
        initialIndex={previewIndex}
        characterAssets={endCharacterAssets}
        branding={{
          brandName: brandName.trim() || null,
          logoUrl: logoUrl.trim() || null,
          primaryColor: primaryColor.trim() || null,
          hidePlatformWatermark,
        }}
        endAnnouncement={endAnnouncement}
      />

      {/* Confirmation warning before destructive stop additions/removals on live hunts. */}
      <Modal
        open={destructiveWarning !== null}
        onClose={() => setDestructiveWarning(null)}
        title="Reset Live Player Progress?"
        icon={<AlertTriangle size={18} />}
        accentColor="var(--red)"
      >
        {destructiveWarning && (
          <>
            <div className="banner bannerWarn" style={{ marginBottom: 14 }}>
              Adding or removing stops on a published hunt replaces the stop list and{' '}
              <strong>resets progress for all joined players</strong> (discovered stops,
              checkpoints, completion status, and pinned routes).
            </div>
            <p className="shareLead" style={{ marginBottom: 12 }}>
              Changes detected:{' '}
              <strong>
                {[
                  destructiveWarning.addedCount > 0
                    ? `+${destructiveWarning.addedCount} added`
                    : null,
                  destructiveWarning.removedCount > 0
                    ? `-${destructiveWarning.removedCount} removed`
                    : null,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </strong>
              .
            </p>
            <div
              className="card"
              style={{
                padding: '12px 14px',
                marginBottom: 16,
                background: 'var(--surface-2)',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                gap: 10,
                textAlign: 'center',
              }}
            >
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--amber-light)' }}>
                  {destructiveWarning.playingNow}
                </div>
                <div className="fieldHelp" style={{ margin: 0 }}>Playing now</div>
              </div>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--sky)' }}>
                  {destructiveWarning.inProgress}
                </div>
                <div className="fieldHelp" style={{ margin: 0 }}>In progress</div>
              </div>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--green)' }}>
                  {destructiveWarning.completed}
                </div>
                <div className="fieldHelp" style={{ margin: 0 }}>Completed</div>
              </div>
              <div>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text)' }}>
                  {destructiveWarning.totalJoined}
                </div>
                <div className="fieldHelp" style={{ margin: 0 }}>Total joined</div>
              </div>
            </div>
            <p className="fieldHelp" style={{ marginBottom: 16 }}>
              Tip: If you only wanted to change stop order, drag stops in the list instead —
              reordering uses the non-destructive order API and keeps every player&apos;s progress.
            </p>
            <div className="modalActions">
              <button
                type="button"
                className="btnGhost"
                onClick={() => setDestructiveWarning(null)}
              >
                Cancel &amp; Keep Progress
              </button>
              <button
                type="button"
                className="btnPrimary"
                style={{ background: 'var(--red)', color: '#fff' }}
                onClick={() => void executePublish()}
                disabled={saving}
              >
                {saving ? 'Saving…' : 'Save & Reset Progress'}
              </button>
            </div>
          </>
        )}
      </Modal>

      {/* Post-publish share sheet. */}
      <Modal
        open={publishedGame !== null}
        onClose={() => setPublishedGame(null)}
        title="Hunt published"
        icon={<Share2 size={18} />}
        accentColor="var(--amber)"
      >
        {publishedGame && (
          <>
            <p className="shareLead">
              Your hunt is live, and this publish dealt a new order of locations — the link below
              carries it. Opening the link takes players straight to this hunt and asks whether
              they want to join. Publish again (or press Save Changes) to deal and share a
              different order. Download the JSON file to keep a reusable copy you can upload on
              the Create Game screen later to reopen and edit this hunt.
            </p>

            {/* The order just dealt: what teams joining from this link will walk,
                and where this publish ends. Recomputed on every publish. */}
            <label className="fieldLabel" htmlFor="share-order">
              <Sparkles size={12} /> This publish&apos;s order
            </label>
            <div id="share-order" className="shareCode mono" style={{ whiteSpace: 'normal' }}>
              {buildHuntOrder(publishedGame).summary}
            </div>
            <p className="fieldHelp">
              A tagged treasure location is held back for last; when no location is ticked as the
              treasure, the whole list is shuffled and the last one here is where that hunt ends.
            </p>

            <div className="fieldLabel">
              <Link2 size={12} /> Invite link
            </div>
            <ShareLink
              url={inviteUrl}
              title={publishedGame.title}
              text={shareSummary(publishedGame)}
              subject={getShareSubject(publishedGame)}
              onCopyBlocked={() =>
                setError(
                  'Copy was blocked by the browser — the link above is still selectable.'
                )
              }
            />

            <div className="shareCode mono">{publishedGame.shareCode ?? publishedGame.id}</div>
            <div className="shareActions">
              {/* Copying the link now lives in the share sheet above, which
                  owns its own "Copied" state. */}
              <button type="button" className="btnGhost" onClick={handleCopyShare}>
                <Copy size={16} />
                Copy full message
              </button>
              <button
                type="button"
                className="btnGhost"
                onClick={() => downloadHuntGame(publishedGame)}
                title="Save this hunt as a JSON file"
              >
                <Download size={16} />
                Download JSON
              </button>
              <button
                type="button"
                className="btnGhost"
                onClick={() => setPublishedGame(null)}
              >
                Done
              </button>
            </div>
            <details className="shareDetails">
              <summary>Show full share text</summary>
              <pre className="sharePreview mono">
                {buildGameShareMessage(publishedGame, currentOrigin(), inviteUrl)}
              </pre>
            </details>

            {/* Who is playing, and how far each of them has got. Sits under the
                share sheet because that is where a creator's attention already is
                after publishing: the moment they start waiting for players to
                arrive. */}
            <HuntPlayersPanel huntId={publishedGame.id} />
          </>
        )}
      </Modal>
    </div>
  );
}

/** Suspense wrapper: lets Next prerender a static shell before the query params
 *  (used to detect edit mode) are available on the client. */
export default function CreatorEditPage() {
  return (
    <Suspense fallback={<div className="page">Loading editor…</div>}>
      <CreatorEditor />
    </Suspense>
  );
}
