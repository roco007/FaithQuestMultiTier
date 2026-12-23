import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HuntScoringService } from './hunt-scoring.service.js';
import { HuntGateService } from './hunt-gate.service.js';

describe('HuntScoringService', () => {
  const scoring = new HuntScoringService();
  const stops = [
    { id: 's1', points: 100, hintPenaltyPoints: 20, hintPenaltySeconds: 60 },
    { id: 's2', points: 150, hintPenaltyPoints: 30, hintPenaltySeconds: 90 },
    { id: 's3', points: 200, hintPenaltyPoints: 0, hintPenaltySeconds: 0 },
  ];

  it('sums cleared stop points minus unique hint penalties, floored at 0', () => {
    const res = scoring.compute(stops, ['s1', 's2', 's1'], ['s1', 's1']);
    assert.deepEqual(res, {
      basePoints: 250,
      hintPenaltyPoints: 20,
      penaltySeconds: 60,
      score: 230,
    });

    const floored = scoring.compute(
      [{ id: 'x', points: 10, hintPenaltyPoints: 50, hintPenaltySeconds: 30 }],
      ['x'],
      ['x'],
    );
    assert.equal(floored.score, 0);
    assert.equal(floored.penaltySeconds, 30);
  });

  it('ranks teams by score, stopsCleared, completed, adjustedElapsedMs, then joinedAtMs', () => {
    const ranked = scoring.rankTeams([
      { participantId: 'p-slow-pen', score: 250, stopsCleared: 2, completed: true, totalElapsedMs: 120_000, penaltySeconds: 60, joinedAtMs: 10 },
      { participantId: 'p-fast', score: 250, stopsCleared: 2, completed: true, totalElapsedMs: 150_000, penaltySeconds: 0, joinedAtMs: 20 },
      { participantId: 'p-top', score: 300, stopsCleared: 2, completed: true, totalElapsedMs: 300_000, penaltySeconds: 0, joinedAtMs: 30 },
      { participantId: 'p-active', score: 100, stopsCleared: 1, completed: false, totalElapsedMs: null, penaltySeconds: 0, joinedAtMs: 40 },
    ]);
    assert.deepEqual(
      ranked.map((r) => [r.rank, r.participantId, r.adjustedElapsedMs]),
      [
        [1, 'p-top', 300_000],
        [2, 'p-fast', 150_000],
        [3, 'p-slow-pen', 180_000],
        [4, 'p-active', null],
      ],
    );
  });
});

describe('HuntGateService QR_SCAN support', () => {
  const gate = new HuntGateService();

  it('matches QR payloads case- and trim-insensitively and rejects mismatches', () => {
    const stop = {
      key: 'KEY1',
      questions: null,
      challengeType: 'QR_SCAN',
      qrExpectedValue: 'FAITHQUEST-STOP-1',
    };
    assert.deepEqual(gate.evaluate(stop, 'KEY1', undefined, ' faithquest-stop-1 '), { ok: true });
    assert.deepEqual(gate.evaluate(stop, 'KEY1', undefined, 'WRONG-CODE'), {
      ok: false,
      reason: 'INVALID_QR_CODE',
    });
    assert.deepEqual(gate.evaluate(stop, 'KEY1', undefined, undefined), {
      ok: false,
      reason: 'INVALID_QR_CODE',
    });
  });
});
