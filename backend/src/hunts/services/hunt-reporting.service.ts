import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ApiException } from '../../common/exceptions/api.exception.js';
import { HuntRouteService } from './hunt-route.service.js';
import { HuntScoringService } from './hunt-scoring.service.js';
import {
  ACTIVE_WINDOW_MINUTES,
  toHuntPlayerDto,
  type HuntLeaderboardDto,
  type HuntPlayersDto,
  type PhotoSubmissionDto,
  type StopIndex,
} from '../hunt.mapper.js';
import type { ReviewPhotoSubmissionDto } from '../dto/competition.dto.js';
import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  asStringArray,
  assertOwnsHunt,
  findHuntOrFail,
  isUniqueViolation,
  toPhotoSubmissionDto,
} from './hunt-shared.js';

/**
 * Organizer reporting, photo-proof moderation queue, and public leaderboard.
 */
@Injectable()
export class HuntReportingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly routes: HuntRouteService,
    private readonly scoring: HuntScoringService,
  ) {}

  /**
   * `GET /hunts/:huntId/players` — the creator's progress report with global
   * summary counts and route-ordered checkpoint timelines.
   */
  async listPlayers(
    userId: string,
    huntId: string,
    query: PaginationQueryDto,
  ): Promise<HuntPlayersDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    assertOwnsHunt(hunt.creatorId, userId, 'Only the creator can see who is playing.');

    const now = new Date();
    const include = {
      user: { select: { username: true, displayName: true } },
      checkpoints: { orderBy: { routePosition: 'asc' as const } },
    } satisfies Prisma.HuntParticipantInclude;

    const [total, players, completed, active, recent, pendingPhotoCount] = await Promise.all([
      this.prisma.huntParticipant.count({ where: { huntId: hunt.id } }),
      this.prisma.huntParticipant.findMany({
        where: { huntId: hunt.id },
        include,
        orderBy: [{ joinedAt: 'desc' }, { teamName: 'asc' }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.huntParticipant.count({ where: { huntId: hunt.id, completed: true } }),
      this.prisma.huntParticipant.count({ where: { huntId: hunt.id, completed: false } }),
      this.prisma.huntParticipant.count({
        where: {
          huntId: hunt.id,
          completed: false,
          lastSeenAt: { gte: new Date(now.getTime() - ACTIVE_WINDOW_MINUTES * 60 * 1000) },
        },
      }),
      this.prisma.photoSubmission.count({
        where: { huntId: hunt.id, status: 'PENDING' },
      }),
    ]);

    const stops = new Map<string, StopIndex>(
      hunt.nodes.map((node) => [
        node.id,
        { order: node.sequence, title: node.questNode.title },
      ]),
    );

    return {
      items: players.map((player) => toHuntPlayerDto(player, stops, hunt.nodes.length, now)),
      total,
      page: query.page,
      limit: query.limit,
      summary: {
        totalJoined: total,
        playingNow: recent,
        completed,
        inProgress: active,
        pendingPhotoCount,
      },
    };
  }

  /** `GET /hunts/:huntId/photo-proofs` — host approval queue (author-only). */
  async listPhotoSubmissions(
    userId: string,
    huntId: string,
    status?: string,
  ): Promise<PhotoSubmissionDto[]> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    assertOwnsHunt(hunt.creatorId, userId, 'Only the organizer can review photo proofs.');

    const validStatus =
      status === 'PENDING' || status === 'APPROVED' || status === 'REJECTED' ? status : undefined;

    const rows = await this.prisma.photoSubmission.findMany({
      where: {
        huntId: hunt.id,
        ...(validStatus ? { status: validStatus } : {}),
      },
      include: {
        participant: { select: { teamName: true, userId: true } },
        node: { include: { questNode: { select: { title: true } } } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    });

    return rows.map((row) => toPhotoSubmissionDto(row, row.participant, row.node.questNode.title));
  }

  /**
   * `PATCH /hunts/:huntId/photo-proofs/:submissionId` — host approves or rejects.
   * Approving atomically clears the stop, records its checkpoint, and updates score.
   */
  async reviewPhotoSubmission(
    userId: string,
    huntId: string,
    submissionId: string,
    dto: ReviewPhotoSubmissionDto,
  ): Promise<PhotoSubmissionDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    assertOwnsHunt(hunt.creatorId, userId, 'Only the organizer can review photo proofs.');

    const submission = await this.prisma.photoSubmission.findFirst({
      where: { id: submissionId, huntId: hunt.id },
      include: {
        participant: true,
        node: { include: { questNode: { select: { title: true } } } },
      },
    });
    if (!submission) {
      throw ApiException.notFound('NOT_FOUND', 'That photo submission does not exist.');
    }

    const reviewedAt = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const reviewed = await tx.photoSubmission.update({
        where: { id: submission.id },
        data: {
          status: dto.decision,
          reviewedBy: userId,
          reviewedAt,
          rejectionReason:
            dto.decision === 'REJECTED' ? dto.rejectionReason?.trim() || null : null,
        },
      });

      if (dto.decision === 'APPROVED') {
        const participant = submission.participant;
        const discovered = asStringArray(participant.discoveredNodeIds);
        if (!discovered.includes(submission.nodeId)) {
          const updatedIds = [...discovered, submission.nodeId];
          const usedHints = asStringArray(participant.usedHintNodeIds);
          const breakdown = this.scoring.compute(hunt.nodes, updatedIds, usedHints);
          const publishedRoute = asStringArray(hunt.route);
          const pinnedRoute = asStringArray(participant.route);
          const route = this.routes.resolve(
            hunt.nodes.map((node) => ({ id: node.id, isTreasure: node.isTreasure })),
            pinnedRoute.length > 0 ? pinnedRoute : null,
            publishedRoute.length > 0 ? publishedRoute : null,
          );
          const routePos = Math.max(
            1,
            route.findIndex((s) => s.id === submission.nodeId) + 1,
          );
          const isComplete = updatedIds.length >= route.length;

          await tx.huntParticipant.update({
            where: { id: participant.id },
            data: {
              discoveredNodeIds: updatedIds,
              currentNode: updatedIds.length,
              score: breakdown.score,
              penaltySeconds: breakdown.penaltySeconds,
              hintPenaltyPoints: breakdown.hintPenaltyPoints,
              completed: isComplete,
              completedAt: isComplete ? reviewedAt : null,
              lastSeenAt: reviewedAt,
            },
          });

          try {
            await tx.huntCheckpointEvent.create({
              data: {
                participantId: participant.id,
                huntId: hunt.id,
                nodeId: submission.nodeId,
                routePosition: routePos,
                reachedAt: reviewedAt,
                elapsedMs: Math.max(0, reviewedAt.getTime() - participant.joinedAt.getTime()),
              },
            });
          } catch (error) {
            if (!isUniqueViolation(error)) throw error;
          }
        }
      }

      return reviewed;
    });

    return toPhotoSubmissionDto(updated, submission.participant, submission.node.questNode.title);
  }

  /**
   * `GET /hunts/:huntId/leaderboard` — ranked competitive standings (exposes NO
   * guestTokens, GPS, keys, or answers).
   */
  async getLeaderboard(huntId: string): Promise<HuntLeaderboardDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    const participants = await this.prisma.huntParticipant.findMany({
      where: { huntId: hunt.id },
      select: {
        id: true,
        teamName: true,
        userId: true,
        discoveredNodeIds: true,
        usedHintNodeIds: true,
        score: true,
        penaltySeconds: true,
        hintPenaltyPoints: true,
        completed: true,
        joinedAt: true,
        completedAt: true,
      },
    });

    const ranked = this.scoring.rankTeams(
      participants.map((p) => {
        const discovered = asStringArray(p.discoveredNodeIds);
        const hints = asStringArray(p.usedHintNodeIds);
        const totalElapsedMs =
          p.completedAt === null ? null : Math.max(0, p.completedAt.getTime() - p.joinedAt.getTime());
        return {
          participantId: p.id,
          teamName: p.teamName?.trim() || (p.userId ? 'Player' : 'Guest'),
          isGuest: p.userId === null,
          score: p.score,
          stopsCleared: discovered.length,
          totalStops: hunt.nodes.length,
          completed: p.completed,
          totalElapsedMs,
          penaltySeconds: p.penaltySeconds,
          hintPenaltyPoints: p.hintPenaltyPoints,
          hintsUsed: hints.length,
          joinedAtMs: p.joinedAt.getTime(),
        };
      }),
    );

    return {
      huntId: hunt.id,
      title: hunt.title,
      totalStops: hunt.nodes.length,
      items: ranked.map(({ joinedAtMs: _joinedAtMs, ...entry }) => entry),
    };
  }
}
