'use client';

import { Trophy } from 'lucide-react';
import type { HuntLeaderboardEntryDto } from '@/lib/api/types';
import { formatDuration } from '../utils/datetime';

function medalFor(rank: number): string {
  if (rank === 1) return '🥇';
  if (rank === 2) return '🥈';
  if (rank === 3) return '🥉';
  return `#${rank}`;
}

export function HuntLeaderboard({
  items,
  isLoading,
  error,
}: {
  items: HuntLeaderboardEntryDto[];
  isLoading?: boolean;
  error?: string | null;
}) {
  if (error) {
    return <p className="reportMuted">{error}</p>;
  }
  if (isLoading && items.length === 0) {
    return <p className="reportMuted">Loading leaderboard…</p>;
  }
  if (items.length === 0) {
    return (
      <p className="reportMuted">
        No teams on the leaderboard yet. Rankings appear once teams join and clear stops.
      </p>
    );
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="reportTable" aria-label="Team leaderboard">
        <thead>
          <tr>
            <th scope="col">Rank</th>
            <th scope="col">Team</th>
            <th scope="col">Stops</th>
            <th scope="col">Score</th>
            <th scope="col">Time</th>
            <th scope="col">Penalties</th>
          </tr>
        </thead>
        <tbody>
          {items.map((entry) => (
            <tr key={entry.participantId}>
              <td style={{ fontWeight: 800, whiteSpace: 'nowrap' }}>
                {entry.rank <= 3 ? (
                  <span aria-label={`Rank ${entry.rank}`}>{medalFor(entry.rank)}</span>
                ) : (
                  <span style={{ color: 'var(--text-muted)' }}>#{entry.rank}</span>
                )}
              </td>
              <td>
                <span style={{ fontWeight: 700, color: 'var(--text)' }}>
                  {entry.teamName}
                </span>{' '}
                {entry.isGuest && (
                  <span className="reportBadge" style={{ marginLeft: 4 }}>
                    guest
                  </span>
                )}
              </td>
              <td>
                {entry.stopsCleared}/{entry.totalStops}
              </td>
              <td style={{ fontWeight: 800, color: 'var(--amber-light)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {entry.rank === 1 && <Trophy size={13} aria-hidden="true" />}
                  {entry.score} pts
                </span>
              </td>
              <td>
                {entry.completed
                  ? formatDuration(entry.adjustedElapsedMs ?? entry.totalElapsedMs)
                  : 'In progress'}
              </td>
              <td style={{ color: 'var(--text-dim)', fontSize: 12 }}>
                {entry.hintsUsed === 0
                  ? '—'
                  : `${entry.hintsUsed} hint${entry.hintsUsed === 1 ? '' : 's'} (-${entry.hintPenaltyPoints}p / +${entry.penaltySeconds}s)`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
