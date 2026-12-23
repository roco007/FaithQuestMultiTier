'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Users,
  Clock,
  CheckCircle2,
  PlayCircle,
  AlertTriangle,
  Download,
  Trophy,
  Camera,
  Check,
  X,
} from 'lucide-react';
import type {
  HuntLeaderboardEntryDto,
  HuntPlayerDto,
  PhotoSubmissionDto,
} from '@/lib/api/types';
import { huntsApi } from '@/lib/api/hunts.api';
import { serverIdFor } from '../services/remoteGameRepository';
import { useHuntPlayers } from '../hooks/useHuntPlayers';
import { formatDuration, formatIst } from '../utils/datetime';
import { buildHuntReportCsv, downloadCsvFile } from '../utils/csvExport';
import { PlayerLocationsMap, STALE_AFTER_MS } from './PlayerLocationsMap';
import { Checkpoints } from './PlayerCheckpoints';
import { HuntLeaderboard } from './HuntLeaderboard';

type PanelTab = 'players' | 'leaderboard' | 'photos';

/**
 * How often the report — and so the map — refreshes.
 *
 * 3 s, matching the interval players report their position on
 * (`LOCATION_PING_INTERVAL_MS`): the creator sees each fix within one interval of
 * it being taken, and never sees a gap the players' own reporting could not
 * have filled either.
 */
const POLL_INTERVAL_MS = 3_000;

/**
 * The creator's view of who is playing their game.
 *
 * Every time here is stored as UTC and rendered in IST (see `utils/datetime`).
 * The app is India-facing, so +05:30 is the only zone that makes sense to read;
 * because IST has no daylight saving, a fixed offset stays correct all year.
 */
export function HuntPlayersPanel({ huntId }: { huntId: string }) {
  const { data, isLoading, error, page, setPage, reload } = useHuntPlayers(huntId);
  // Which player's checkpoint timeline is open. Null = the list only, so the
  // panel stays scannable when a hunt has fifty players on it.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<PanelTab>('players');
  const [exportingCsv, setExportingCsv] = useState(false);

  const [leaderboard, setLeaderboard] = useState<HuntLeaderboardEntryDto[]>([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);

  const [photos, setPhotos] = useState<PhotoSubmissionDto[]>([]);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [photosError, setPhotosError] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  // A marker only turns grey when its fix *ages past* the threshold, which no
  // amount of polling would notice on its own: two fetches 3 s apart can both
  // land inside the window. This ticks so staleness is re-evaluated in real time.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  const loadLeaderboard = useCallback(async () => {
    setLbLoading(true);
    setLbError(null);
    try {
      const serverId = await serverIdFor(huntId);
      const res = await huntsApi.leaderboard(serverId);
      setLeaderboard(res.items);
    } catch (err) {
      setLbError(err instanceof Error ? err.message : 'Could not load leaderboard.');
    } finally {
      setLbLoading(false);
    }
  }, [huntId]);

  const loadPhotos = useCallback(async () => {
    setPhotosLoading(true);
    setPhotosError(null);
    try {
      const serverId = await serverIdFor(huntId);
      const list = await huntsApi.listPhotoProofs(serverId);
      setPhotos(list);
    } catch (err) {
      setPhotosError(err instanceof Error ? err.message : 'Could not load photo proofs.');
    } finally {
      setPhotosLoading(false);
    }
  }, [huntId]);

  useEffect(() => {
    if (tab === 'leaderboard') void loadLeaderboard();
    if (tab === 'photos') void loadPhotos();
  }, [tab, loadLeaderboard, loadPhotos]);

  const handleReviewPhoto = async (
    submissionId: string,
    decision: 'APPROVED' | 'REJECTED',
  ) => {
    setReviewingId(submissionId);
    try {
      const serverId = await serverIdFor(huntId);
      const updated = await huntsApi.reviewPhotoProof(serverId, submissionId, {
        decision,
        rejectionReason: decision === 'REJECTED' ? rejectReasons[submissionId]?.trim() || undefined : undefined,
      });
      setPhotos((prev) => prev.map((row) => (row.id === submissionId ? updated : row)));
      reload();
    } catch (err) {
      setPhotosError(err instanceof Error ? err.message : 'Could not update photo status.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleDownloadCsv = async () => {
    if (!data || exportingCsv) return;
    setExportingCsv(true);
    try {
      let rows = data.items;
      // Fetch all pages when the roster exceeds one page so the CSV is complete.
      if (data.total > data.items.length) {
        const serverId = await serverIdFor(huntId);
        const collected: HuntPlayerDto[] = [];
        const limit = 100;
        const totalPages = Math.ceil(data.total / limit);
        for (let p = 1; p <= totalPages; p += 1) {
          const res = await huntsApi.players(serverId, { page: p, limit });
          collected.push(...res.items);
        }
        rows = collected;
      }
      const csv = buildHuntReportCsv(rows);
      const stamp = new Date().toISOString().slice(0, 10);
      downloadCsvFile(`hunt-report-${stamp}.csv`, csv);
    } catch (err) {
      console.warn('[report] CSV export failed:', err);
    } finally {
      setExportingCsv(false);
    }
  };

  if (error) {
    return (
      <div className="reportNotice">
        <AlertTriangle size={16} aria-hidden />
        <span>{error}</span>
      </div>
    );
  }

  if (!data) {
    return (
      <p className="reportMuted">{isLoading ? 'Loading players…' : 'No report yet.'}</p>
    );
  }

  const { summary, items, total, limit } = data;
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const pendingPhotoCount = summary.pendingPhotoCount ?? 0;
  // Only players with a complete fix can be drawn, so the caption and the map
  // agree on the same number.
  const withPosition = items.filter(hasPosition);

  return (
    <section className="reportPanel" aria-label="Player progress">
      {/* Hovering a dot opens a card of that team's stats. The stats are also in
          the list below, which is the keyboard- and screen-reader-accessible path:
          Leaflet markers are not focusable here, so this card is an enhancement
          for pointer users rather than the only way to reach the information. */}
      <PlayerLocationsMap players={items} now={now} />
      <p className="mapCaption">
        {withPosition.length === 0
          ? 'No team has reported a position yet. Teams appear here as soon as they start playing — only their last position is ever kept, never the route they walked.'
          : `Showing ${withPosition.length} of ${items.length} team${
              items.length === 1 ? '' : 's'
            } on this page. Updates every ${POLL_INTERVAL_MS / 1000}s; a grey dot is a position more than ${
              STALE_AFTER_MS / 1000
            }s old.`}
      </p>

      <header className="reportSummary" style={{ alignItems: 'center' }}>
        <Stat icon={<Users size={16} aria-hidden />} label="Joined" value={summary.totalJoined} />
        <Stat
          icon={<PlayCircle size={16} aria-hidden />}
          label="Playing now"
          value={summary.playingNow}
          hint="seen in the last 5 minutes"
        />
        <Stat icon={<Clock size={16} aria-hidden />} label="Still going" value={summary.inProgress} />
        <Stat
          icon={<CheckCircle2 size={16} aria-hidden />}
          label="Finished"
          value={summary.completed}
        />
        <button
          type="button"
          className="btnGhost"
          style={{ marginLeft: 'auto', padding: '7px 12px', fontSize: 12.5 }}
          onClick={() => void handleDownloadCsv()}
          disabled={exportingCsv || items.length === 0}
        >
          <Download size={14} aria-hidden="true" />
          {exportingCsv ? 'Exporting…' : 'Download CSV Report'}
        </button>
      </header>

      <div
        role="tablist"
        aria-label="Report views"
        style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'players'}
          className={tab === 'players' ? 'btnPrimary' : 'btnGhost'}
          style={{ padding: '6px 12px', fontSize: 12.5 }}
          onClick={() => setTab('players')}
        >
          <Users size={13} aria-hidden="true" />
          Players ({summary.totalJoined})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'leaderboard'}
          className={tab === 'leaderboard' ? 'btnPrimary' : 'btnGhost'}
          style={{ padding: '6px 12px', fontSize: 12.5 }}
          onClick={() => setTab('leaderboard')}
        >
          <Trophy size={13} aria-hidden="true" />
          Leaderboard
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'photos'}
          className={tab === 'photos' ? 'btnPrimary' : 'btnGhost'}
          style={{ padding: '6px 12px', fontSize: 12.5 }}
          onClick={() => setTab('photos')}
        >
          <Camera size={13} aria-hidden="true" />
          Photo Proofs{pendingPhotoCount > 0 ? ` (${pendingPhotoCount})` : ''}
        </button>
      </div>

      {tab === 'leaderboard' && (
        <HuntLeaderboard items={leaderboard} isLoading={lbLoading} error={lbError} />
      )}

      {tab === 'photos' && (
        <PhotoApprovalQueue
          items={photos}
          isLoading={photosLoading}
          error={photosError}
          reviewingId={reviewingId}
          rejectReasons={rejectReasons}
          onReasonChange={(id, value) =>
            setRejectReasons((prev) => ({ ...prev, [id]: value }))
          }
          onReview={(id, decision) => void handleReviewPhoto(id, decision)}
          onRefresh={() => void loadPhotos()}
        />
      )}

      {tab === 'players' && (
        <>
          {items.length === 0 ? (
            <p className="reportMuted">
              Nobody has joined this game yet. Share the link — everyone who opens it, with or
              without an account, will appear here.
            </p>
          ) : (
            <ul className="reportList">
              {items.map((player) => (
                <PlayerRow
                  key={player.participantId}
                  player={player}
                  isExpanded={expandedId === player.participantId}
                  onToggle={() =>
                    setExpandedId(
                      expandedId === player.participantId ? null : player.participantId,
                    )
                  }
                />
              ))}
            </ul>
          )}

          {pageCount > 1 && (
            <nav className="reportPager" aria-label="Report pages">
              <button type="button" onClick={() => setPage(page - 1)} disabled={page <= 1}>
                Previous
              </button>
              <span>
                Page {page} of {pageCount}
              </span>
              <button
                type="button"
                onClick={() => setPage(page + 1)}
                disabled={page >= pageCount}
              >
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

function PhotoApprovalQueue({
  items,
  isLoading,
  error,
  reviewingId,
  rejectReasons,
  onReasonChange,
  onReview,
  onRefresh,
}: {
  items: PhotoSubmissionDto[];
  isLoading: boolean;
  error: string | null;
  reviewingId: string | null;
  rejectReasons: Record<string, string>;
  onReasonChange: (id: string, value: string) => void;
  onReview: (id: string, decision: 'APPROVED' | 'REJECTED') => void;
  onRefresh: () => void;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {error && <p className="banner bannerWarn">{error}</p>}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="btnGhost"
          style={{ padding: '5px 10px', fontSize: 12 }}
          onClick={onRefresh}
          disabled={isLoading}
        >
          {isLoading ? 'Refreshing…' : 'Refresh queue'}
        </button>
      </div>
      {items.length === 0 ? (
        <p className="reportMuted">
          {isLoading
            ? 'Loading photo proofs…'
            : 'No photo proof submissions yet.'}
        </p>
      ) : (
        items.map((sub) => {
          const busy = reviewingId === sub.id;
          return (
            <div
              key={sub.id}
              className="card"
              style={{
                padding: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                background: 'var(--surface-2)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  {sub.teamName} — {sub.stopName}
                </span>
                <span
                  className="pill"
                  style={{
                    color:
                      sub.status === 'APPROVED'
                        ? 'var(--green)'
                        : sub.status === 'REJECTED'
                          ? 'var(--red)'
                          : 'var(--amber-light)',
                  }}
                >
                  {sub.status}
                </span>
              </div>
              <a
                href={sub.publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: 'inline-block', maxWidth: 280 }}
              >
                <img
                  src={sub.publicUrl}
                  alt={`Photo proof from ${sub.teamName} at ${sub.stopName}`}
                  style={{
                    width: '100%',
                    maxHeight: 200,
                    objectFit: 'cover',
                    borderRadius: 10,
                    border: '1px solid var(--border)',
                  }}
                />
              </a>
              {sub.note && (
                <p className="cardSubtitle" style={{ margin: 0, fontSize: 12.5 }}>
                  Note: {sub.note}
                </p>
              )}
              {sub.status === 'REJECTED' && sub.rejectionReason && (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--red)' }}>
                  Reason: {sub.rejectionReason}
                </p>
              )}
              <div className="fieldHelp" style={{ margin: 0 }}>
                Submitted {formatIst(sub.createdAt)}
              </div>
              {sub.status === 'PENDING' && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    className="input"
                    style={{ flex: '1 1 180px', padding: '7px 10px', fontSize: 12.5 }}
                    placeholder="Optional rejection reason…"
                    value={rejectReasons[sub.id] ?? ''}
                    onChange={(e) => onReasonChange(sub.id, e.target.value)}
                  />
                  <button
                    type="button"
                    className="btnGreen"
                    style={{ padding: '7px 12px', fontSize: 12.5 }}
                    disabled={busy}
                    onClick={() => onReview(sub.id, 'APPROVED')}
                  >
                    <Check size={14} aria-hidden="true" />
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btnDanger"
                    style={{ padding: '7px 12px', fontSize: 12.5 }}
                    disabled={busy}
                    onClick={() => onReview(sub.id, 'REJECTED')}
                  >
                    <X size={14} aria-hidden="true" />
                    Reject
                  </button>
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

/** One headline number with its label. */
function Stat({
  icon,
  label,
  value,
  hint,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  hint?: string;
}) {
  return (
    <div className="reportStat">
      <span className="reportStatIcon">{icon}</span>
      <span className="reportStatValue">{value}</span>
      <span className="reportStatLabel">{label}</span>
      {hint && <span className="reportStatHint">{hint}</span>}
    </div>
  );
}

/**
 * True when this player has a complete, drawable fix — all three fields or none.
 *
 * Duplicated from `PlayerLocationsMap` rather than imported so the caption under
 * the map and the map itself cannot disagree about who is counted.
 */
function hasPosition(player: HuntPlayerDto): boolean {
  return (
    player.latitude !== null && player.longitude !== null && player.locationAt !== null
  );
}

/** A player: the summary line, plus their timeline when expanded. */
function PlayerRow({
  player,
  isExpanded,
  onToggle,
}: {
  player: HuntPlayerDto;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  // A guest is identified only by the name they typed, so fall back to something
  // honest rather than blank: "Unnamed player" reads as a data gap, "Guest" is
  // what the row actually is.
  const name = player.teamName?.trim() || (player.isGuest ? 'Guest' : 'Unnamed player');

  return (
    <li className="reportRow">
      <button
        type="button"
        className="reportRowHead"
        onClick={onToggle}
        aria-expanded={isExpanded}
      >
        <span className="reportName">
          {name}
          {player.isGuest ? (
            <span className="reportBadge" title="Played without an account">
              guest
            </span>
          ) : (
            <span
              className="reportBadgeAccount"
              title="Linked to an account"
            >
              {player.accountDisplayName || player.accountUsername}
            </span>
          )}
        </span>

        <span className="reportMeta">
          <span className="reportProgress">
            {player.stopsCleared}/{player.totalStops}
          </span>
          <span style={{ color: 'var(--amber-light)', fontWeight: 700 }}>
            {player.score ?? 0} pts
          </span>

          {player.completed ? (
            <span className="reportDone">
              Finished in {formatDuration(player.adjustedElapsedMs ?? player.totalElapsedMs)}
            </span>
          ) : (
            <span className="reportStuck">
              {player.currentStopName
                ? `At stop ${player.currentRoutePosition}: ${player.currentStopName}`
                : 'Not started'}
            </span>
          )}

          {player.isActive && <span className="reportLive">playing now</span>}

          <span className="reportJoined">joined {formatIst(player.joinedAt)}</span>
        </span>
      </button>

      {isExpanded && <Checkpoints player={player} />}
    </li>
  );
}
