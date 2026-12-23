import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ApiException } from '../../common/exceptions/api.exception.js';
import { HuntRouteService } from './hunt-route.service.js';
import { HuntGateService } from './hunt-gate.service.js';
import { HuntScoringService } from './hunt-scoring.service.js';
import { PhotoStorageService } from './photo-storage.service.js';
import {
  toHuntDto,
  toHuntProgressDto,
  type HuntJoinDto,
  type HuntProgressDto,
  type PhotoSubmissionDto,
} from '../hunt.mapper.js';
import type { SubmitPhotoProofDto, UseHintDto } from '../dto/competition.dto.js';
import type { DiscoverHuntStopDto, JoinHuntDto, ReportLocationDto } from '../dto/join-hunt.dto.js';
import type { RequestUser } from '../../common/decorators/auth.decorators.js';
import { Prisma } from '../../generated/prisma/client.js';
import { isGuestToken, issueGuestToken } from '../guest-identity.js';
import {
  HUNT_INCLUDE,
  asStringArray,
  findHuntOrFail,
  isUniqueViolation,
  toPhotoSubmissionDto,
} from './hunt-shared.js';

/**
 * Player-side gameplay flow: idempotent join (and re-dealing a missing route),
 * progress lookup, live GPS heartbeat, stop discovery gate, hints, and photo
 * proof upload.
 */
@Injectable()
export class HuntPlayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly routes: HuntRouteService,
    private readonly gate: HuntGateService,
    private readonly scoring: HuntScoringService,
    private readonly photoStorage: PhotoStorageService,
  ) {}

  /**
   * `POST /hunts/join` — idempotent membership, open to guests.
   *
   * Re-joining preserves the player's pinned route and progress; if a creator's
   * stop replacement previously cleared `route` to NULL/empty, a fresh route is
   * dealt and saved so the player is never stranded without stops.
   */
  async join(user: RequestUser | undefined, dto: JoinHuntDto): Promise<HuntJoinDto> {
    const hunt = dto.shareCode
      ? await this.prisma.hunt.findUnique({
          where: { shareCode: dto.shareCode.trim().toUpperCase() },
          include: HUNT_INCLUDE,
        })
      : await this.prisma.hunt.findUnique({
          where: { id: dto.huntId as string },
          include: HUNT_INCLUDE,
        });

    if (!hunt) {
      throw ApiException.notFound(
        'NOT_FOUND',
        'No hunt matches that code. Ask the creator to resend it.',
      );
    }
    if (hunt.status === 'DRAFT' || hunt.status === 'ARCHIVED') {
      throw ApiException.businessRule(
        'HUNT_NOT_PUBLISHED',
        'This hunt has not been published yet.',
      );
    }
    if (hunt.nodes.length === 0) {
      throw ApiException.businessRule(
        'HUNT_NOT_PUBLISHED',
        'This hunt has no stops yet.',
      );
    }

    // A signed-in player is never identified by a guest token.
    const guestToken = user ? null : (dto.guestToken ?? issueGuestToken());
    const teamName = dto.teamName?.trim() || user?.username || 'Guest';

    const identity: Prisma.HuntParticipantWhereUniqueInput = user
      ? { huntId_userId: { huntId: hunt.id, userId: user.id } }
      : { huntId_guestToken: { huntId: hunt.id, guestToken: guestToken! } };

    const existing = await this.prisma.huntParticipant.findUnique({ where: identity });
    if (existing) {
      const existingRoute = asStringArray(existing.route);
      // If a creator's stop edit cleared this participant's route to NULL,
      // deal them a fresh route on re-join so they don't stay pinned to nothing.
      const resolvedRoute =
        existingRoute.length > 0
          ? existingRoute
          : await this.dealNextParticipantRoute(hunt.id, hunt.nodes);

      await this.prisma.huntParticipant.update({
        where: { id: existing.id },
        data: {
          ...(dto.teamName?.trim() ? { teamName } : {}),
          ...(existingRoute.length === 0 ? { route: resolvedRoute } : {}),
          lastSeenAt: new Date(),
        },
      });
      return {
        ...toHuntDto(hunt),
        route: resolvedRoute,
        ...(guestToken ? { guestToken } : {}),
      };
    }

    const route = await this.dealNextParticipantRoute(hunt.id, hunt.nodes);

    try {
      await this.prisma.huntParticipant.create({
        data: {
          huntId: hunt.id,
          userId: user?.id ?? null,
          guestToken,
          teamName,
          route,
          discoveredNodeIds: [],
          lastSeenAt: new Date(),
        },
      });
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
    }

    return {
      ...toHuntDto(hunt),
      route,
      ...(guestToken ? { guestToken } : {}),
    };
  }

  /** `GET /hunts/:huntId/progress` — the caller's own round. */
  async getProgress(
    user: RequestUser | undefined,
    huntId: string,
    guestToken?: string,
  ): Promise<HuntProgressDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    const participant = await this.resolveParticipant(hunt.id, user, guestToken);
    if (!participant) {
      throw ApiException.forbidden(
        'HUNT_NOT_JOINED',
        'Join this hunt before tracking its progress.',
      );
    }
    return toHuntProgressDto(participant, hunt.id);
  }

  /** `POST /hunts/:huntId/location` — overwrites the single latest GPS slot. */
  async reportLocation(
    user: RequestUser | undefined,
    huntId: string,
    dto: ReportLocationDto,
  ): Promise<HuntProgressDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    if (hunt.status === 'DRAFT' || hunt.status === 'ARCHIVED') {
      throw ApiException.businessRule(
        'HUNT_NOT_PUBLISHED',
        'This hunt has not been published yet.',
      );
    }

    const participant = await this.resolveParticipant(hunt.id, user, dto.guestToken);
    if (!participant) {
      throw ApiException.forbidden(
        'HUNT_NOT_JOINED',
        'Join this hunt before reporting your location.',
      );
    }

    const updated = await this.prisma.huntParticipant.update({
      where: { id: participant.id },
      data: {
        latitude: dto.latitude,
        longitude: dto.longitude,
        locationAt: new Date(),
        lastSeenAt: new Date(),
      },
    });

    return toHuntProgressDto(updated, hunt.id);
  }

  /** `POST /hunts/:huntId/discover` — enforces route order, gate, and scoring. */
  async discover(
    user: RequestUser | undefined,
    huntId: string,
    dto: DiscoverHuntStopDto,
  ): Promise<HuntProgressDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    if (hunt.status === 'DRAFT' || hunt.status === 'ARCHIVED') {
      throw ApiException.businessRule(
        'HUNT_NOT_PUBLISHED',
        'This hunt has not been published yet.',
      );
    }

    const participant = await this.resolveParticipant(hunt.id, user, dto.guestToken);
    if (!participant) {
      throw ApiException.forbidden(
        'HUNT_NOT_JOINED',
        'Join this hunt before discovering its stops.',
      );
    }
    if (participant.completed) {
      throw ApiException.businessRule(
        'HUNT_COMPLETED',
        'You have already finished this hunt.',
      );
    }

    const discovered = asStringArray(participant.discoveredNodeIds);
    const publishedRoute = asStringArray(hunt.route);
    const pinnedRoute = asStringArray(participant.route);
    const route = this.routes.resolve(
      hunt.nodes.map((node) => ({ id: node.id, isTreasure: node.isTreasure })),
      pinnedRoute.length > 0 ? pinnedRoute : null,
      publishedRoute.length > 0 ? publishedRoute : null,
    );

    const nextStop = route.find((stop) => !discovered.includes(stop.id));
    if (!nextStop) {
      throw ApiException.businessRule(
        'HUNT_COMPLETED',
        'There are no stops left in your route.',
      );
    }
    if (nextStop.id !== dto.nodeId) {
      throw ApiException.businessRule(
        'OUT_OF_ORDER_DISCOVERY',
        'That is not your next stop — follow your own route.',
        { expectedNodeId: nextStop.id },
      );
    }

    const stop = hunt.nodes.find((node) => node.id === nextStop.id);
    if (!stop) {
      throw ApiException.notFound('NOT_FOUND', 'That stop is no longer part of this hunt.');
    }

    if (stop.challengeType === 'PHOTO_PROOF') {
      const approved = await this.prisma.photoSubmission.findFirst({
        where: {
          huntId: hunt.id,
          participantId: participant.id,
          nodeId: stop.id,
          status: 'APPROVED',
        },
        select: { id: true },
      });
      if (!approved) {
        throw ApiException.businessRule(
          'PHOTO_PROOF_REQUIRED',
          'Upload a photo proof and wait for host approval to clear this stop.',
        );
      }
    }

    const verdict = this.gate.evaluate(
      {
        key: stop.key,
        questions: stop.questions,
        challengeType: stop.challengeType,
        qrExpectedValue: stop.qrExpectedValue,
      },
      dto.key,
      dto.answers,
      dto.qrValue,
    );
    if (!verdict.ok) {
      if (verdict.reason === 'INVALID_KEY') {
        throw ApiException.businessRule(
          'INVALID_KEY',
          "That key doesn't match. Use the key on screen — it is the one handed over for this location.",
        );
      }
      if (verdict.reason === 'INVALID_QR_CODE') {
        throw ApiException.businessRule(
          'INVALID_QR_CODE',
          "That QR code doesn't match this location. Scan the official code placed here.",
        );
      }
      throw ApiException.businessRule(
        'WRONG_ANSWER',
        "Not quite — answer this stop's questions to continue.",
        verdict.questionId ? { questionId: verdict.questionId } : undefined,
      );
    }

    const updatedIds = [...discovered, stop.id];
    const usedHints = asStringArray(participant.usedHintNodeIds);
    const breakdown = this.scoring.compute(hunt.nodes, updatedIds, usedHints);
    const isComplete = updatedIds.length >= route.length;
    const reachedAt = new Date();
    const routePosition = route.findIndex((entry) => entry.id === nextStop.id) + 1;

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.huntParticipant.update({
        where: { id: participant.id },
        data: {
          discoveredNodeIds: updatedIds,
          currentNode: updatedIds.length,
          score: breakdown.score,
          penaltySeconds: breakdown.penaltySeconds,
          hintPenaltyPoints: breakdown.hintPenaltyPoints,
          completed: isComplete,
          completedAt: isComplete ? reachedAt : null,
          lastSeenAt: reachedAt,
        },
      });

      try {
        await tx.huntCheckpointEvent.create({
          data: {
            participantId: participant.id,
            huntId: hunt.id,
            nodeId: stop.id,
            routePosition,
            reachedAt,
            elapsedMs: Math.max(0, reachedAt.getTime() - participant.joinedAt.getTime()),
          },
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }

      return row;
    });

    return toHuntProgressDto(updated, hunt.id);
  }

  /**
   * `POST /hunts/:huntId/hint` — unlock a stop's optional hint, applying any
   * configured point/time penalty exactly once (idempotent per stop).
   */
  async useHint(
    user: RequestUser | undefined,
    huntId: string,
    dto: UseHintDto,
  ): Promise<{
    nodeId: string;
    hint: string;
    penaltyPointsApplied: number;
    penaltySecondsApplied: number;
    alreadyUnlocked: boolean;
    progress: HuntProgressDto;
  }> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    const participant = await this.resolveParticipant(hunt.id, user, dto.guestToken);
    if (!participant) {
      throw ApiException.forbidden('HUNT_NOT_JOINED', 'Join this hunt before requesting a hint.');
    }
    const stop = hunt.nodes.find((node) => node.id === dto.nodeId);
    if (!stop) {
      throw ApiException.notFound('NOT_FOUND', 'That stop is not part of this hunt.');
    }

    const discovered = asStringArray(participant.discoveredNodeIds);
    const usedHints = asStringArray(participant.usedHintNodeIds);
    const alreadyUnlocked = usedHints.includes(stop.id);
    const nextHints = alreadyUnlocked ? usedHints : [...usedHints, stop.id];
    const breakdown = this.scoring.compute(hunt.nodes, discovered, nextHints);

    const updated = alreadyUnlocked
      ? participant
      : await this.prisma.huntParticipant.update({
          where: { id: participant.id },
          data: {
            usedHintNodeIds: nextHints,
            score: breakdown.score,
            penaltySeconds: breakdown.penaltySeconds,
            hintPenaltyPoints: breakdown.hintPenaltyPoints,
            lastSeenAt: new Date(),
          },
        });

    return {
      nodeId: stop.id,
      hint: stop.questNode.clue ?? '',
      penaltyPointsApplied: alreadyUnlocked ? 0 : stop.hintPenaltyPoints,
      penaltySecondsApplied: alreadyUnlocked ? 0 : stop.hintPenaltySeconds,
      alreadyUnlocked,
      progress: toHuntProgressDto(updated, hunt.id),
    };
  }

  /**
   * `POST /hunts/:huntId/photo-proof` — upload a `PHOTO_PROOF` image to
   * Supabase Storage and enqueue it for host review.
   */
  async submitPhotoProof(
    user: RequestUser | undefined,
    huntId: string,
    dto: SubmitPhotoProofDto,
  ): Promise<PhotoSubmissionDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    const participant = await this.resolveParticipant(hunt.id, user, dto.guestToken);
    if (!participant) {
      throw ApiException.forbidden('HUNT_NOT_JOINED', 'Join this hunt before submitting a photo.');
    }
    const stop = hunt.nodes.find((node) => node.id === dto.nodeId);
    if (!stop) {
      throw ApiException.notFound('NOT_FOUND', 'That stop is not part of this hunt.');
    }
    if (stop.challengeType !== 'PHOTO_PROOF') {
      throw ApiException.badRequest(
        'VALIDATION_ERROR',
        'This stop does not accept photo proof submissions.',
      );
    }

    const uploaded = await this.photoStorage.uploadDataUrl(
      hunt.id,
      participant.id,
      dto.dataUrl,
    );

    const created = await this.prisma.photoSubmission.create({
      data: {
        huntId: hunt.id,
        participantId: participant.id,
        nodeId: stop.id,
        storagePath: uploaded.storagePath,
        publicUrl: uploaded.publicUrl,
        note: dto.note?.trim() || null,
        status: 'PENDING',
      },
      include: {
        participant: { select: { teamName: true, userId: true } },
        node: { include: { questNode: { select: { title: true } } } },
      },
    });

    return toPhotoSubmissionDto(created, created.participant, created.node.questNode.title);
  }

  /** Queries existing participants' routes and deals an unexplored variation. */
  private async dealNextParticipantRoute(
    huntId: string,
    nodes: Array<{ id: string; isTreasure: boolean }>,
  ): Promise<string[]> {
    const existingParticipants = await this.prisma.huntParticipant.findMany({
      where: { huntId },
      select: { route: true },
    });
    const existingRoutes = existingParticipants
      .map((p) => asStringArray(p.route))
      .filter((r) => r.length > 0);

    return this.routes.dealUniqueRoute(
      nodes.map((node) => ({ id: node.id, isTreasure: node.isTreasure })),
      existingRoutes,
    );
  }

  /** Finds the participant row addressed by session (always preferred) or guest token. */
  private async resolveParticipant(
    huntId: string,
    user: RequestUser | undefined,
    guestToken?: string,
  ): Promise<Prisma.HuntParticipantGetPayload<Record<string, never>> | null> {
    if (user) {
      return this.prisma.huntParticipant.findUnique({
        where: { huntId_userId: { huntId, userId: user.id } },
      });
    }
    if (!guestToken || !isGuestToken(guestToken)) return null;
    return this.prisma.huntParticipant.findUnique({
      where: { huntId_guestToken: { huntId, guestToken } },
    });
  }
}
