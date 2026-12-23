import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiException } from '../../common/exceptions/api.exception.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { HuntsService } from '../hunts.service.js';
import { HuntAuthoringService } from './hunt-authoring.service.js';
import { HuntPlayService } from './hunt-play.service.js';
import { HuntReportingService } from './hunt-reporting.service.js';
import { HuntRouteService } from './hunt-route.service.js';
import { HuntGateService } from './hunt-gate.service.js';
import { HuntScoringService } from './hunt-scoring.service.js';
import type { PhotoStorageService } from './photo-storage.service.js';
import type { HuntWithRelations } from './hunt-shared.js';

function makeHunt(overrides: Partial<HuntWithRelations> = {}): HuntWithRelations {
  const now = new Date('2026-12-23T10:00:00.000Z');
  return {
    id: 'hunt-1234567890',
    title: 'Heritage Walk',
    description: 'Walk the historic square',
    shareCode: 'ABC234',
    creatorId: 'owner-1',
    endAnnouncement: 'Meet at the fountain',
    endCharacterAssetId: 'end-char',
    brandName: 'City Tours',
    logoUrl: 'https://example.com/logo.png',
    primaryColor: '#123456',
    hidePlatformWatermark: true,
    status: 'PUBLISHED',
    route: ['node-1', 'node-2'],
    publishedAt: now,
    createdAt: now,
    updatedAt: now,
    creator: { username: 'host', displayName: 'Host User' },
    participants: [{ id: 'part-1', userId: 'player-1' }],
    nodes: [
      {
        id: 'node-1',
        huntId: 'hunt-1234567890',
        questNodeId: 'q-1',
        sequence: 1,
        characterType: 'guardian',
        characterAssetId: 'char-a',
        sponsorBannerId: null,
        altitudeMeters: 0,
        key: 'SECRET-KEY-1',
        questions: [{ id: 'qq1', prompt: 'Year built?', answer: '1890' }],
        isTreasure: false,
        challengeType: 'KEY_QUIZ',
        qrExpectedValue: 'QR-SECRET-1',
        points: 100,
        hintPenaltyPoints: 15,
        hintPenaltySeconds: 30,
        photoPrompt: null,
        questNode: {
          id: 'q-1',
          slug: 'clock-tower',
          title: 'Clock Tower',
          subtitle: 'Old Square',
          description: 'Historic clock tower',
          type: 'LOCATION',
          latitude: 12.9716,
          longitude: 77.5946,
          radiusMeters: 50,
          clue: 'SECRET CLUE AT NORTH ARCH',
          category: 'heritage',
          xpReward: 100,
          puzzlePayload: null,
          rewardBadgeId: null,
          rewardItemId: null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      },
      {
        id: 'node-2',
        huntId: 'hunt-1234567890',
        questNodeId: 'q-2',
        sequence: 2,
        characterType: 'treasure',
        characterAssetId: 'char-b',
        sponsorBannerId: null,
        altitudeMeters: 0,
        key: 'SECRET-KEY-2',
        questions: [{ id: 'qq2', prompt: 'Secret color?', answer: 'azure' }],
        isTreasure: true,
        challengeType: 'QR_SCAN',
        qrExpectedValue: 'QR-SECRET-2',
        points: 200,
        hintPenaltyPoints: 25,
        hintPenaltySeconds: 60,
        photoPrompt: null,
        questNode: {
          id: 'q-2',
          slug: 'fountain',
          title: 'Central Fountain',
          subtitle: 'Plaza',
          description: 'Central fountain',
          type: 'LOCATION',
          latitude: 12.9722,
          longitude: 77.5955,
          radiusMeters: 40,
          clue: 'SECRET TREASURE CLUE',
          category: 'heritage',
          xpReward: 150,
          puzzlePayload: null,
          rewardBadgeId: null,
          rewardItemId: null,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      },
    ],
    ...overrides,
  } as HuntWithRelations;
}

describe('HuntAuthoringService.update stop replacement', () => {
  it('deletes stale checkpoints/nodes, clears Hunt.route, and resets all participant progress', async () => {
    const hunt = makeHunt();
    const calls: Array<{ op: string; args: unknown }> = [];

    const tx = {
      huntCheckpointEvent: {
        deleteMany: async (args: unknown) => {
          calls.push({ op: 'huntCheckpointEvent.deleteMany', args });
          return { count: 2 };
        },
      },
      huntNode: {
        deleteMany: async (args: unknown) => {
          calls.push({ op: 'huntNode.deleteMany', args });
          return { count: 2 };
        },
        createMany: async (args: unknown) => {
          calls.push({ op: 'huntNode.createMany', args });
          return { count: 1 };
        },
      },
      hunt: {
        update: async (args: unknown) => {
          calls.push({ op: 'hunt.update', args });
          return hunt;
        },
      },
      huntParticipant: {
        updateMany: async (args: unknown) => {
          calls.push({ op: 'huntParticipant.updateMany', args });
          return { count: 1 };
        },
      },
    };

    const prisma = {
      hunt: { findUnique: async () => hunt },
      questNode: {
        findMany: async () => [{ id: 'q-1', slug: 'clock-tower' }],
      },
      $transaction: async <T>(fn: (client: typeof tx) => Promise<T>) => fn(tx),
    } as unknown as PrismaService;

    const service = new HuntAuthoringService(
      prisma,
      new HuntRouteService(),
      new HuntGateService(),
    );

    await service.update('owner-1', hunt.id, {
      stops: [{ questNodeId: 'q-1', characterType: 'guardian', altitudeMeters: 0, key: 'newkey' }],
    });

    assert.deepEqual(
      calls.map((c) => c.op),
      [
        'huntCheckpointEvent.deleteMany',
        'huntNode.deleteMany',
        'hunt.update',
        'huntParticipant.updateMany',
        'huntNode.createMany',
        'hunt.update',
      ],
    );
    assert.deepEqual(calls[0].args, { where: { huntId: hunt.id } });
    assert.deepEqual(calls[1].args, { where: { huntId: hunt.id } });
    assert.deepEqual(calls[2].args, {
      where: { id: hunt.id },
      data: { route: Prisma.JsonNull },
    });
    assert.deepEqual(calls[3].args, {
      where: { huntId: hunt.id },
      data: {
        route: Prisma.JsonNull,
        discoveredNodeIds: [],
        usedHintNodeIds: [],
        score: 0,
        penaltySeconds: 0,
        hintPenaltyPoints: 0,
        currentNode: 0,
        completed: false,
        completedAt: null,
      },
    });
  });

  it('does not touch checkpoints, nodes, or participants on metadata-only updates', async () => {
    const hunt = makeHunt();
    const calls: string[] = [];

    const tx = {
      huntCheckpointEvent: {
        deleteMany: async () => {
          calls.push('huntCheckpointEvent.deleteMany');
        },
      },
      huntNode: {
        deleteMany: async () => {
          calls.push('huntNode.deleteMany');
        },
        createMany: async () => {
          calls.push('huntNode.createMany');
        },
      },
      huntParticipant: {
        updateMany: async () => {
          calls.push('huntParticipant.updateMany');
        },
      },
      hunt: {
        update: async () => {
          calls.push('hunt.update');
          return { ...hunt, title: 'Renamed Walk' };
        },
      },
    };

    const prisma = {
      hunt: { findUnique: async () => hunt },
      $transaction: async <T>(fn: (client: typeof tx) => Promise<T>) => fn(tx),
    } as unknown as PrismaService;

    const service = new HuntAuthoringService(
      prisma,
      new HuntRouteService(),
      new HuntGateService(),
    );

    const dto = await service.update('owner-1', hunt.id, { title: 'Renamed Walk' });
    assert.equal(dto.title, 'Renamed Walk');
    assert.deepEqual(calls, ['hunt.update']);
  });
});

describe('HuntPlayService.join route re-dealing', () => {
  function createPlayService(existingParticipant: Record<string, unknown> | null) {
    const updatedCalls: Array<Record<string, unknown>> = [];
    const createdCalls: Array<Record<string, unknown>> = [];
    const hunt = makeHunt();

    const prisma = {
      hunt: { findUnique: async () => hunt },
      huntParticipant: {
        findUnique: async () => existingParticipant,
        findMany: async () => (existingParticipant?.route ? [{ route: existingParticipant.route }] : []),
        update: async (args: Record<string, unknown>) => {
          updatedCalls.push(args);
          return existingParticipant;
        },
        create: async (args: Record<string, unknown>) => {
          createdCalls.push(args);
          return args;
        },
      },
    } as unknown as PrismaService;

    const service = new HuntPlayService(
      prisma,
      new HuntRouteService(),
      new HuntGateService(),
      new HuntScoringService(),
      {} as PhotoStorageService,
    );

    return { service, hunt, updatedCalls, createdCalls };
  }

  it('deals and persists a fresh route when an existing participant has route: null', async () => {
    const { service, hunt, updatedCalls } = createPlayService({
      id: 'part-1',
      huntId: 'hunt-1234567890',
      userId: 'player-1',
      route: null,
      teamName: 'Old Name',
    });

    const result = await service.join(
      { id: 'player-1', username: 'alice', email: 'alice@example.com', role: 'USER' },
      { shareCode: hunt.shareCode },
    );

    // With 2 stops (1 walkable + 1 treasure), dealUniqueRoute reverses the
    // authored order so the first fresh route differs from ['node-1', 'node-2'].
    assert.deepEqual(result.route, ['node-2', 'node-1']);
    assert.equal(updatedCalls.length, 1);
    const data = updatedCalls[0].data as Record<string, unknown>;
    assert.deepEqual(data.route, result.route);
    assert.equal(data.teamName, undefined);
  });

  it('deals and persists a fresh route when an existing participant has route: []', async () => {
    const { service, hunt, updatedCalls } = createPlayService({
      id: 'part-1',
      huntId: 'hunt-1234567890',
      userId: 'player-1',
      route: [],
      teamName: 'Team A',
    });

    const result = await service.join(
      { id: 'player-1', username: 'alice', email: 'alice@example.com', role: 'USER' },
      { shareCode: hunt.shareCode, teamName: 'Team B' },
    );

    assert.equal(result.route?.length, 2);
    const data = updatedCalls[0].data as Record<string, unknown>;
    assert.deepEqual(data.route, result.route);
    assert.equal(data.teamName, 'Team B');
  });

  it('preserves an existing non-empty route without overwriting it', async () => {
    const pinnedRoute = ['node-1', 'node-2'];
    const { service, hunt, updatedCalls } = createPlayService({
      id: 'part-1',
      huntId: 'hunt-1234567890',
      userId: 'player-1',
      route: pinnedRoute,
      teamName: 'Team A',
    });

    const result = await service.join(
      { id: 'player-1', username: 'alice', email: 'alice@example.com', role: 'USER' },
      { shareCode: hunt.shareCode },
    );

    assert.deepEqual(result.route, pinnedRoute);
    const data = updatedCalls[0].data as Record<string, unknown>;
    assert.equal('route' in data, false);
  });

  it('tolerates P2002 race on fresh guest join and returns the issued guestToken', async () => {
    const hunt = makeHunt();
    const prisma = {
      hunt: { findUnique: async () => hunt },
      huntParticipant: {
        findUnique: async () => null,
        findMany: async () => [],
        create: async () => {
          throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
            code: 'P2002',
            clientVersion: '7.10.1',
          });
        },
      },
    } as unknown as PrismaService;

    const service = new HuntPlayService(
      prisma,
      new HuntRouteService(),
      new HuntGateService(),
      new HuntScoringService(),
      {} as PhotoStorageService,
    );

    const result = await service.join(undefined, { shareCode: hunt.shareCode });
    assert.equal(typeof result.guestToken, 'string');
    assert.equal(result.guestToken?.length, 64);
    assert.equal(result.route?.length, 2);
  });
});

describe('HuntsService public share-code preview sanitization', () => {
  const forbiddenKeys = new Set([
    'key',
    'questions',
    'hint',
    'clue',
    'latitude',
    'longitude',
    'qrExpectedValue',
    'characters',
    'route',
  ]);

  function assertNoForbiddenKeys(obj: unknown, path = 'root'): void {
    if (!obj || typeof obj !== 'object') return;
    if (Array.isArray(obj)) {
      obj.forEach((item, index) => assertNoForbiddenKeys(item, `${path}[${index}]`));
      return;
    }
    for (const [key, value] of Object.entries(obj)) {
      assert.equal(
        forbiddenKeys.has(key),
        false,
        `Unexpected sensitive field "${key}" leaked at ${path}.${key}`,
      );
      assertNoForbiddenKeys(value, `${path}.${key}`);
    }
  }

  it('strips keys, answers, clues, QR secrets, coordinates, characters, and route from by-code/:code', async () => {
    const hunt = makeHunt();
    const prisma = {
      hunt: { findUnique: async () => hunt },
    } as unknown as PrismaService;

    const service = new HuntsService(
      prisma,
      {} as HuntAuthoringService,
      {} as HuntPlayService,
      {} as HuntReportingService,
    );

    const preview = await service.findByShareCode('abc234');
    assertNoForbiddenKeys(preview);

    const serialized = JSON.stringify(preview);
    assert.equal(serialized.includes('SECRET-KEY-1'), false);
    assert.equal(serialized.includes('QR-SECRET-2'), false);
    assert.equal(serialized.includes('SECRET CLUE'), false);
    assert.equal(serialized.includes('1890'), false);
    assert.equal(serialized.includes('12.9716'), false);

    assert.equal(preview.shareCode, 'ABC234');
    assert.equal(preview.stopCount, 2);
    assert.equal(preview.brandName, 'City Tours');
  });

  it('returns 404 for DRAFT or ARCHIVED hunts on public preview', async () => {
    const prisma = {
      hunt: { findUnique: async () => makeHunt({ status: 'DRAFT' }) },
    } as unknown as PrismaService;

    const service = new HuntsService(
      prisma,
      {} as HuntAuthoringService,
      {} as HuntPlayService,
      {} as HuntReportingService,
    );

    await assert.rejects(
      () => service.findPreviewByShareCode('ABC234'),
      (error: unknown) => error instanceof ApiException && error.getStatus() === 404,
    );
  });
});

describe('HuntReportingService.listPlayers', () => {
  it('computes global summary counts, sorts checkpoints by routePosition, and enforces owner access', async () => {
    const hunt = makeHunt();
    const joinedAt = new Date('2026-12-23T09:00:00.000Z');
    const reached1 = new Date('2026-12-23T09:05:00.000Z');
    const reached2 = new Date('2026-12-23T09:10:00.000Z');

    let countCall = 0;
    const prisma = {
      hunt: { findUnique: async () => hunt },
      huntParticipant: {
        count: async () => {
          countCall += 1;
          // total, completed, active, recent
          return [4, 1, 3, 2][countCall - 1] ?? 0;
        },
        findMany: async () => [
          {
            id: 'part-1',
            huntId: hunt.id,
            userId: 'player-1',
            guestToken: null,
            teamName: 'Trailblazers',
            route: ['node-1', 'node-2'],
            discoveredNodeIds: ['node-1', 'node-2'],
            usedHintNodeIds: ['node-1'],
            currentNode: 2,
            score: 285,
            penaltySeconds: 30,
            hintPenaltyPoints: 15,
            completed: true,
            joinedAt,
            completedAt: reached2,
            lastSeenAt: reached2,
            latitude: null,
            longitude: null,
            locationAt: null,
            user: { username: 'alice', displayName: 'Alice' },
            checkpoints: [
              {
                id: 'cp-2',
                participantId: 'part-1',
                huntId: hunt.id,
                nodeId: 'node-2',
                routePosition: 2,
                reachedAt: reached2,
                elapsedMs: 600_000,
              },
              {
                id: 'cp-1',
                participantId: 'part-1',
                huntId: hunt.id,
                nodeId: 'node-1',
                routePosition: 1,
                reachedAt: reached1,
                elapsedMs: 300_000,
              },
            ],
          },
        ],
      },
      photoSubmission: {
        count: async () => 5,
      },
    } as unknown as PrismaService;

    const reporting = new HuntReportingService(
      prisma,
      new HuntRouteService(),
      new HuntScoringService(),
    );

    await assert.rejects(
      () => reporting.listPlayers('stranger', hunt.id, { page: 1, limit: 20, skip: 0 }),
      (error: unknown) => error instanceof ApiException && error.getStatus() === 403,
    );

    const report = await reporting.listPlayers('owner-1', hunt.id, {
      page: 1,
      limit: 20,
      skip: 0,
    });

    assert.deepEqual(report.summary, {
      totalJoined: 4,
      playingNow: 2,
      completed: 1,
      inProgress: 3,
      pendingPhotoCount: 5,
    });
    assert.deepEqual(
      report.items[0].checkpoints.map((cp) => [cp.routePosition, cp.nodeId]),
      [
        [1, 'node-1'],
        [2, 'node-2'],
      ],
    );
  });
});
