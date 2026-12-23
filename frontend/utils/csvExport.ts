import type { HuntPlayerDto } from '@/lib/api/types';
import { formatDuration, formatIstPrecise } from './datetime';

/**
 * Escapes one CSV cell per RFC 4180 and guards against spreadsheet formula
 * injection (`=`, `+`, `-`, `@`, tab, CR).
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Builds a complete CSV report for a hunt's players including team,
 * account/guest status, score, hint penalties, total/adjusted time, and
 * per-stop timestamps (`Stop N Name`, `Stop N Reached (IST)`).
 */
export function buildHuntReportCsv(players: HuntPlayerDto[]): string {
  const maxStops = players.reduce(
    (max, player) => Math.max(max, player.totalStops, player.checkpoints.length),
    0,
  );

  const headers: string[] = [
    'Team',
    'Identity Type',
    'Account',
    'Status',
    'Stops Cleared',
    'Total Stops',
    'Score',
    'Hints Used',
    'Hint Penalty (pts)',
    'Hint Penalty (s)',
    'Total Time',
    'Adjusted Time',
    'Joined (IST)',
    'Completed (IST)',
  ];

  for (let i = 1; i <= maxStops; i += 1) {
    headers.push(`Stop ${i} Name`, `Stop ${i} Reached (IST)`);
  }

  const rows: string[][] = [headers];

  for (const player of players) {
    const team = player.teamName?.trim() || (player.isGuest ? 'Guest' : 'Unnamed player');
    const identityType = player.isGuest ? 'Guest' : 'Account';
    const account = player.isGuest
      ? ''
      : player.accountDisplayName || player.accountUsername || '';
    const status = player.completed
      ? 'Completed'
      : player.isActive
        ? 'Playing now'
        : player.stopsCleared > 0
          ? 'In progress'
          : 'Not started';

    const byPosition = new Map(player.checkpoints.map((cp) => [cp.routePosition, cp]));
    const row: unknown[] = [
      team,
      identityType,
      account,
      status,
      player.stopsCleared,
      player.totalStops,
      player.score ?? 0,
      player.hintsUsed ?? 0,
      player.hintPenaltyPoints ?? 0,
      player.penaltySeconds ?? 0,
      formatDuration(player.totalElapsedMs),
      formatDuration(player.adjustedElapsedMs ?? player.totalElapsedMs),
      formatIstPrecise(player.joinedAt),
      formatIstPrecise(player.completedAt),
    ];

    for (let i = 1; i <= maxStops; i += 1) {
      const cp = byPosition.get(i);
      row.push(cp?.stopName ?? '', cp ? formatIstPrecise(cp.reachedAt) : '');
    }

    rows.push(row.map(escapeCsvCell));
  }

  return rows.map((cols) => cols.join(',')).join('\r\n');
}

/** Triggers a browser CSV file download with UTF-8 BOM for Excel compatibility. */
export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
