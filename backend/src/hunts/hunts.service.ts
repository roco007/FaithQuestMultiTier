import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/exceptions/api.exception.js';
import {
  toHuntDto,
  toHuntPreviewDto,
  type HuntDto,
  type HuntJoinDto,
  type HuntLeaderboardDto,
  type HuntPlayersDto,
  type HuntPreviewDto,
  type HuntProgressDto,
  type PhotoSubmissionDto,
} from './hunt.mapper.js';
import { HuntAuthoringService } from './services/hunt-authoring.service.js';
import { HuntPlayService } from './services/hunt-play.service.js';
import { HuntReportingService } from './services/hunt-reporting.service.js';
import { HUNT_INCLUDE, findHuntOrFail } from './services/hunt-shared.js';
import type {
  ReviewPhotoSubmissionDto,
  SubmitPhotoProofDto,
  UseHintDto,
} from './dto/competition.dto.js';
import type {
  CreateHuntDto,
  FindHuntsQueryDto,
  ReorderHuntStopsDto,
  UpdateHuntDto,
} from './dto/hunt.dto.js';
import type { DiscoverHuntStopDto, JoinHuntDto, ReportLocationDto } from './dto/join-hunt.dto.js';
import type { Paginated, PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import type { RequestUser } from '../common/decorators/auth.decorators.js';
import type { Prisma } from '../generated/prisma/client.js';

export { HUNT_INCLUDE } from './services/hunt-shared.js';

/**
 * Facade over the hunts domain services (`HuntAuthoringService`,
 * `HuntPlayService`, `HuntReportingService`), plus read/preview queries.
 *
 * Preserves the full controller contract without changing any route or DTO.
 */
@Injectable()
export class HuntsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authoring: HuntAuthoringService,
    private readonly play: HuntPlayService,
    private readonly reporting: HuntReportingService,
  ) {}

  /** `/hunts` — created or joined, always just the caller's own hunts. */
  async findAll(userId: string, query: FindHuntsQueryDto): Promise<Paginated<HuntDto>> {
    const where: Prisma.HuntWhereInput = query.joined
      ? { participants: { some: { userId } } }
      : { creatorId: userId };

    const [total, hunts] = await Promise.all([
      this.prisma.hunt.count({ where }),
      this.prisma.hunt.findMany({
        where,
        include: HUNT_INCLUDE,
        orderBy: { updatedAt: 'desc' },
        skip: query.skip,
        take: query.limit,
      }),
    ]);

    return {
      items: hunts.map(toHuntDto),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  /** `/hunts/:huntId` — the author or a participant may read it. */
  async findOne(huntId: string, userId: string): Promise<HuntDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    const isOwner = hunt.creatorId === userId;
    const isParticipant = hunt.participants.some((row) => row.userId === userId);
    if (!isOwner && !isParticipant) {
      throw ApiException.forbidden(
        'FORBIDDEN',
        'Join this hunt before viewing its stops.',
      );
    }
    return toHuntDto(hunt);
  }

  /** Sanitized public preview of a published hunt (safe for OG / link-preview bots). */
  async findPreviewByShareCode(code: string): Promise<HuntPreviewDto> {
    const hunt = await this.prisma.hunt.findUnique({
      where: { shareCode: code.trim().toUpperCase() },
      include: HUNT_INCLUDE,
    });
    if (!hunt || (hunt.status !== 'PUBLISHED' && hunt.status !== 'ACTIVE')) {
      throw ApiException.notFound('NOT_FOUND', 'No published hunt matches that code.');
    }
    return toHuntPreviewDto(hunt);
  }

  /**
   * Public share-code lookup — intentionally delegates to the sanitized preview
   * mapper so discovery keys, clues, quiz answers, and GPS coordinates are
   * never exposed before a player joins via `POST /hunts/join`.
   */
  async findByShareCode(code: string): Promise<HuntPreviewDto> {
    return this.findPreviewByShareCode(code);
  }

  create(userId: string, dto: CreateHuntDto): Promise<HuntDto> {
    return this.authoring.create(userId, dto);
  }

  update(userId: string, huntId: string, dto: UpdateHuntDto): Promise<HuntDto> {
    return this.authoring.update(userId, huntId, dto);
  }

  reorderStops(
    userId: string,
    huntId: string,
    dto: ReorderHuntStopsDto,
  ): Promise<HuntDto> {
    return this.authoring.reorderStops(userId, huntId, dto);
  }

  remove(userId: string, huntId: string): Promise<{ success: true }> {
    return this.authoring.remove(userId, huntId);
  }

  publish(userId: string, huntId: string): Promise<HuntDto> {
    return this.authoring.publish(userId, huntId);
  }

  join(user: RequestUser | undefined, dto: JoinHuntDto): Promise<HuntJoinDto> {
    return this.play.join(user, dto);
  }

  getProgress(
    user: RequestUser | undefined,
    huntId: string,
    guestToken?: string,
  ): Promise<HuntProgressDto> {
    return this.play.getProgress(user, huntId, guestToken);
  }

  reportLocation(
    user: RequestUser | undefined,
    huntId: string,
    dto: ReportLocationDto,
  ): Promise<HuntProgressDto> {
    return this.play.reportLocation(user, huntId, dto);
  }

  discover(
    user: RequestUser | undefined,
    huntId: string,
    dto: DiscoverHuntStopDto,
  ): Promise<HuntProgressDto> {
    return this.play.discover(user, huntId, dto);
  }

  useHint(user: RequestUser | undefined, huntId: string, dto: UseHintDto) {
    return this.play.useHint(user, huntId, dto);
  }

  submitPhotoProof(
    user: RequestUser | undefined,
    huntId: string,
    dto: SubmitPhotoProofDto,
  ): Promise<PhotoSubmissionDto> {
    return this.play.submitPhotoProof(user, huntId, dto);
  }

  listPlayers(
    userId: string,
    huntId: string,
    query: PaginationQueryDto,
  ): Promise<HuntPlayersDto> {
    return this.reporting.listPlayers(userId, huntId, query);
  }

  listPhotoSubmissions(
    userId: string,
    huntId: string,
    status?: string,
  ): Promise<PhotoSubmissionDto[]> {
    return this.reporting.listPhotoSubmissions(userId, huntId, status);
  }

  reviewPhotoSubmission(
    userId: string,
    huntId: string,
    submissionId: string,
    dto: ReviewPhotoSubmissionDto,
  ): Promise<PhotoSubmissionDto> {
    return this.reporting.reviewPhotoSubmission(userId, huntId, submissionId, dto);
  }

  getLeaderboard(huntId: string): Promise<HuntLeaderboardDto> {
    return this.reporting.getLeaderboard(huntId);
  }
}
