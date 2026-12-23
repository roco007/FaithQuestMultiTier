import { Injectable } from '@nestjs/common';

export interface ScoringStopInput {
  id: string;
  points: number;
  hintPenaltyPoints: number;
  hintPenaltySeconds: number;
}

export interface ScoreBreakdown {
  basePoints: number;
  hintPenaltyPoints: number;
  penaltySeconds: number;
  score: number;
}

export interface RankableTeam {
  participantId: string;
  score: number;
  stopsCleared: number;
  completed: boolean;
  totalElapsedMs: number | null;
  penaltySeconds: number;
  joinedAtMs: number;
}

/**
 * Pure, deterministic scoring & leaderboard ranking helper.
 *
 * Kept simple so event organizers can explain the math to teams in one line:
 *   score = max(0, sum(cleared stop points) - sum(hint penalty points))
 *   adjustedElapsedMs = totalElapsedMs + penaltySeconds * 1000
 */
@Injectable()
export class HuntScoringService {
  compute(
    stops: ScoringStopInput[],
    discoveredNodeIds: string[],
    usedHintNodeIds: string[],
  ): ScoreBreakdown {
    const byId = new Map(stops.map((stop) => [stop.id, stop]));
    const clearedSet = new Set(discoveredNodeIds);
    const hintSet = new Set(usedHintNodeIds);

    let basePoints = 0;
    for (const nodeId of clearedSet) {
      const stop = byId.get(nodeId);
      if (stop) basePoints += Math.max(0, stop.points);
    }

    let hintPenaltyPoints = 0;
    let penaltySeconds = 0;
    for (const nodeId of hintSet) {
      const stop = byId.get(nodeId);
      if (stop) {
        hintPenaltyPoints += Math.max(0, stop.hintPenaltyPoints);
        penaltySeconds += Math.max(0, stop.hintPenaltySeconds);
      }
    }

    return {
      basePoints,
      hintPenaltyPoints,
      penaltySeconds,
      score: Math.max(0, basePoints - hintPenaltyPoints),
    };
  }

  /** Adjusted finish duration in milliseconds (null while still playing). */
  adjustedElapsedMs(totalElapsedMs: number | null, penaltySeconds: number): number | null {
    if (totalElapsedMs === null) return null;
    return Math.max(0, totalElapsedMs) + Math.max(0, penaltySeconds) * 1000;
  }

  /**
   * Leaderboard comparator:
   *  1. Higher score wins
   *  2. More stops cleared breaks score ties
   *  3. Completed rounds beat incomplete rounds
   *  4. Lower adjusted elapsed time wins among finished teams
   *  5. Earlier join time is the final deterministic tie-breaker
   */
  rankTeams<T extends RankableTeam>(teams: T[]): Array<T & { rank: number; adjustedElapsedMs: number | null }> {
    const enriched = teams.map((team) => ({
      ...team,
      adjustedElapsedMs: this.adjustedElapsedMs(team.totalElapsedMs, team.penaltySeconds),
    }));

    enriched.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.stopsCleared !== a.stopsCleared) return b.stopsCleared - a.stopsCleared;
      if (a.completed !== b.completed) return a.completed ? -1 : 1;
      if (a.adjustedElapsedMs !== null && b.adjustedElapsedMs !== null) {
        if (a.adjustedElapsedMs !== b.adjustedElapsedMs) {
          return a.adjustedElapsedMs - b.adjustedElapsedMs;
        }
      }
      return a.joinedAtMs - b.joinedAtMs;
    });

    return enriched.map((team, index) => ({
      ...team,
      rank: index + 1,
    }));
  }
}
