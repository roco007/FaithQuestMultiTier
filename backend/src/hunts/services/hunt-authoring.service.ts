import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ApiException } from '../../common/exceptions/api.exception.js';
import {
  HuntRouteService,
  REORDER_REJECTION_MESSAGES,
  validateReorder,
} from './hunt-route.service.js';
import { HuntGateService } from './hunt-gate.service.js';
import { toHuntDto, type HuntDto } from '../hunt.mapper.js';
import type {
  CreateHuntDto,
  ReorderHuntStopsDto,
  UpdateHuntDto,
} from '../dto/hunt.dto.js';
import { Prisma } from '../../generated/prisma/client.js';
import { randomShortCode } from '../../common/utils/short-code.js';
import { HUNT_INCLUDE, assertOwnsHunt, findHuntOrFail } from './hunt-shared.js';

/**
 * Authoring lifecycle for hunts: creation, stop replacement/reordering,
 * publishing, deletion, and registering creator-placed locations.
 */
@Injectable()
export class HuntAuthoringService {
  private readonly logger = new Logger(HuntAuthoringService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly routes: HuntRouteService,
    private readonly gate: HuntGateService,
  ) {}

  /** `POST /hunts` — creates a DRAFT (or publishes straight away). */
  async create(userId: string, dto: CreateHuntDto): Promise<HuntDto> {
    const stops = await this.resolveStops(userId, dto.stops, dto.nodeIds);

    const hunt = await this.prisma.$transaction(async (tx) => {
      const created = await tx.hunt.create({
        data: {
          title: dto.title,
          description: dto.description?.trim() || null,
          shareCode: await this.allocateShareCode(tx),
          creatorId: userId,
          endAnnouncement: dto.endAnnouncement?.trim() ?? '',
          endCharacterAssetId: dto.endCharacterAssetId?.trim() || null,
          brandName: dto.brandName?.trim() || null,
          logoUrl: dto.logoUrl?.trim() || null,
          primaryColor: dto.primaryColor?.trim().toLowerCase() || null,
          hidePlatformWatermark: dto.hidePlatformWatermark ?? false,
          status: dto.publish ? 'PUBLISHED' : 'DRAFT',
          ...(dto.publish ? { publishedAt: new Date() } : {}),
          nodes: {
            create: stops.map((stop, index) => ({
              questNodeId: stop.questNodeId,
              sequence: index + 1,
              characterType: stop.characterType,
              characterAssetId: stop.characterAssetId ?? null,
              sponsorBannerId: stop.sponsorBannerId ?? null,
              altitudeMeters: stop.altitudeMeters,
              key: stop.key ?? null,
              questions: (stop.questions ?? null) as Prisma.InputJsonValue,
              isTreasure: stop.isTreasure,
              challengeType: stop.challengeType,
              qrExpectedValue: stop.qrExpectedValue ?? null,
              points: stop.points,
              hintPenaltyPoints: stop.hintPenaltyPoints,
              hintPenaltySeconds: stop.hintPenaltySeconds,
              photoPrompt: stop.photoPrompt ?? null,
            })),
          },
        },
        include: HUNT_INCLUDE,
      });

      // A player who authors a hunt is a creator from now on.
      await tx.user.updateMany({
        where: { id: userId, role: 'USER' },
        data: { role: 'CREATOR' },
      });

      return created;
    });

    // Publishing deals the first route — see `publish`.
    return dto.publish ? this.publish(userId, hunt.id) : toHuntDto(hunt);
  }

  /** `PATCH /hunts/:huntId` — author-only. Replacing stops discards the route. */
  async update(userId: string, huntId: string, dto: UpdateHuntDto): Promise<HuntDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    assertOwnsHunt(hunt.creatorId, userId);

    const stops = dto.stops ? await this.resolveStops(userId, dto.stops, undefined) : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (stops) {
        // Replacing the stop list invalidates the dealt order (a route can only
        // name stops that exist) and any progress pinned to it — including
        // completion flags, currentNode, score/hint state, and checkpoint events
        // that pointed at the deleted HuntNode rows.
        await tx.huntCheckpointEvent.deleteMany({ where: { huntId } });
        await tx.huntNode.deleteMany({ where: { huntId } });
        await tx.hunt.update({ where: { id: huntId }, data: { route: Prisma.JsonNull } });
        await tx.huntParticipant.updateMany({
          where: { huntId },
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
        await tx.huntNode.createMany({
          data: stops.map((stop, index) => ({
            huntId,
            questNodeId: stop.questNodeId,
            sequence: index + 1,
            characterType: stop.characterType,
            characterAssetId: stop.characterAssetId ?? null,
            sponsorBannerId: stop.sponsorBannerId ?? null,
            altitudeMeters: stop.altitudeMeters,
            key: stop.key ?? null,
            questions: (stop.questions ?? null) as Prisma.InputJsonValue,
            isTreasure: stop.isTreasure,
            challengeType: stop.challengeType,
            qrExpectedValue: stop.qrExpectedValue ?? null,
            points: stop.points,
            hintPenaltyPoints: stop.hintPenaltyPoints,
            hintPenaltySeconds: stop.hintPenaltySeconds,
            photoPrompt: stop.photoPrompt ?? null,
          })),
        });
      }

      return tx.hunt.update({
        where: { id: huntId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.endAnnouncement !== undefined
            ? { endAnnouncement: dto.endAnnouncement.trim() }
            : {}),
          ...(dto.endCharacterAssetId !== undefined
            ? { endCharacterAssetId: dto.endCharacterAssetId.trim() || null }
            : {}),
          ...(dto.brandName !== undefined
            ? { brandName: dto.brandName?.trim() || null }
            : {}),
          ...(dto.logoUrl !== undefined
            ? { logoUrl: dto.logoUrl?.trim() || null }
            : {}),
          ...(dto.primaryColor !== undefined
            ? { primaryColor: dto.primaryColor?.trim().toLowerCase() || null }
            : {}),
          ...(dto.hidePlatformWatermark !== undefined
            ? { hidePlatformWatermark: dto.hidePlatformWatermark }
            : {}),
        },
        include: HUNT_INCLUDE,
      });
    });

    return toHuntDto(updated);
  }

  /**
   * `PATCH /hunts/:huntId/stops/order` — the author reorders their own stops.
   *
   * Two-phase update parks every stop at a negative sequence first so swapping
   * positions never violates `@@unique([huntId, sequence])`, preserving stop
   * ids, the hunt's dealt route, and every participant's pinned route/progress.
   */
  async reorderStops(
    userId: string,
    huntId: string,
    dto: ReorderHuntStopsDto,
  ): Promise<HuntDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    assertOwnsHunt(hunt.creatorId, userId);

    const requested = dto.nodeIds.map((id) => id.trim()).filter((id) => id.length > 0);
    const currentIds = hunt.nodes.map((node) => node.id);

    const rejection = validateReorder(currentIds, requested);
    if (rejection) {
      throw ApiException.businessRule('VALIDATION_ERROR', REORDER_REJECTION_MESSAGES[rejection]);
    }

    await this.prisma.$transaction(async (tx) => {
      // Phase 1 — park every stop outside the 1..n range.
      for (const [index, node] of hunt.nodes.entries()) {
        await tx.huntNode.update({
          where: { id: node.id },
          data: { sequence: -(index + 1) },
        });
      }

      // Phase 2 — assign final 1..n sequence positions.
      for (const [index, nodeId] of requested.entries()) {
        await tx.huntNode.update({
          where: { id: nodeId },
          data: { sequence: index + 1 },
        });
      }

      await tx.hunt.update({ where: { id: huntId }, data: { updatedAt: new Date() } });
    });

    const reordered = await findHuntOrFail(this.prisma, huntId);
    return toHuntDto(reordered);
  }

  /** `DELETE /hunts/:huntId` — author-only; stops and participants cascade. */
  async remove(userId: string, huntId: string): Promise<{ success: true }> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    assertOwnsHunt(hunt.creatorId, userId);
    await this.prisma.hunt.delete({ where: { id: huntId } });
    return { success: true };
  }

  /**
   * `POST /hunts/:huntId/publish` — the author flips the hunt live and deals a
   * fresh hunt-level route while leaving existing participants' pinned routes alone.
   */
  async publish(userId: string, huntId: string): Promise<HuntDto> {
    const hunt = await findHuntOrFail(this.prisma, huntId);
    assertOwnsHunt(hunt.creatorId, userId);
    if (hunt.nodes.length === 0) {
      throw ApiException.businessRule(
        'HUNT_NOT_PUBLISHED',
        'Add at least one stop before publishing this hunt.',
      );
    }

    const dealt = this.routes.deal(
      hunt.nodes.map((node) => ({ id: node.id, isTreasure: node.isTreasure })),
    );

    const published = await this.prisma.hunt.update({
      where: { id: huntId },
      data: {
        status: 'PUBLISHED',
        publishedAt: new Date(),
        route: dealt.map((stop) => stop.id),
      },
      include: HUNT_INCLUDE,
    });

    return toHuntDto(published);
  }

  /**
   * Normalises the two accepted request shapes (`stops` or bare `nodeIds`) into
   * stop rows and registers any unknown creator-placed locations.
   */
  private async resolveStops(
    creatorId: string,
    stops: CreateHuntDto['stops'],
    nodeIds: string[] | undefined,
  ) {
    const input = stops?.length
      ? stops.map((stop) => ({
          ...stop,
          isTreasure: stop.isTreasure ?? false,
        }))
      : (nodeIds ?? []).map((questNodeId) => ({
          questNodeId,
          characterType: 'guardian',
          altitudeMeters: 0,
          isTreasure: false,
        }));

    if (input.length === 0) {
      throw ApiException.badRequest(
        'VALIDATION_ERROR',
        'A hunt needs at least one stop (send `stops` or `nodeIds`).',
      );
    }

    const ids = input.map((stop) => stop.questNodeId);
    const questNodes = await this.prisma.questNode.findMany({
      where: { OR: [{ id: { in: ids } }, { slug: { in: ids } }] },
      select: { id: true, slug: true },
    });
    const byKey = new Map<string, string>();
    for (const node of questNodes) {
      byKey.set(node.id, node.id);
      byKey.set(node.slug, node.id);
    }

    const custom = new Map<string, string>();
    for (const stop of input) {
      if (byKey.has(stop.questNodeId) || custom.has(stop.questNodeId)) continue;
      custom.set(stop.questNodeId, await this.registerCreatorPlace(creatorId, stop));
    }

    return input.map((stop) => {
      const questNodeId = byKey.get(stop.questNodeId) ?? custom.get(stop.questNodeId);
      if (!questNodeId) {
        throw ApiException.notFound(
          'NOT_FOUND',
          `No quest matches "${stop.questNodeId}" — add it to the catalogue first.`,
        );
      }
      return {
        questNodeId,
        characterType: stop.characterType ?? 'guardian',
        characterAssetId: stop.characterAssetId?.trim() || undefined,
        sponsorBannerId: stop.sponsorBannerId?.trim() || undefined,
        altitudeMeters: stop.altitudeMeters ?? 0,
        key: stop.key ? this.gate.normaliseKey(stop.key) : undefined,
        questions: Array.isArray(stop.questions) ? stop.questions : undefined,
        isTreasure: stop.isTreasure,
        challengeType: stop.challengeType ?? 'KEY_QUIZ',
        qrExpectedValue: stop.qrExpectedValue?.trim() || undefined,
        points: stop.points ?? 100,
        hintPenaltyPoints: stop.hintPenaltyPoints ?? 0,
        hintPenaltySeconds: stop.hintPenaltySeconds ?? 0,
        photoPrompt: stop.photoPrompt?.trim() || undefined,
      };
    });
  }

  /** Registers a creator-placed location as an inactive `QuestNode` and returns its id. */
  private async registerCreatorPlace(
    creatorId: string,
    stop: NonNullable<CreateHuntDto['stops']>[number],
  ): Promise<string> {
    const { latitude, longitude } = stop;
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      throw ApiException.notFound(
        'NOT_FOUND',
        `No quest matches "${stop.questNodeId}" — add it to the catalogue first, or ` +
          "send the place's latitude and longitude so it can be registered.",
      );
    }

    const localPart = stop.questNodeId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'place';
    const slug = `creator_${creatorId.slice(0, 8)}_${localPart}`;

    const node = await this.prisma.questNode.upsert({
      where: { slug },
      create: {
        slug,
        title: stop.title?.trim() || 'Untitled location',
        subtitle: stop.subtitle?.trim() || '',
        description: '',
        type: 'LOCATION',
        latitude,
        longitude,
        radiusMeters: stop.radiusMeters ?? 50,
        clue: stop.clue?.trim() || null,
        category: 'creator',
        xpReward: 0,
        isActive: false,
      },
      update: {
        ...(stop.title?.trim() ? { title: stop.title.trim() } : {}),
        ...(stop.subtitle?.trim() !== undefined ? { subtitle: stop.subtitle?.trim() ?? '' } : {}),
        latitude,
        longitude,
        radiusMeters: stop.radiusMeters ?? 50,
        ...(stop.clue !== undefined ? { clue: stop.clue?.trim() || null } : {}),
      },
      select: { id: true },
    });

    this.logger.log(`Registered creator location "${slug}" for hunt creation`);
    return node.id;
  }

  /** Allocates a unique 6-character join code with bounded retries. */
  private async allocateShareCode(tx: Prisma.TransactionClient): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = randomShortCode();
      const clash = await tx.hunt.findUnique({
        where: { shareCode: candidate },
        select: { id: true },
      });
      if (!clash) return candidate;
      this.logger.warn(`Share-code collision on ${candidate}, retrying`);
    }
    throw ApiException.conflict(
      'CONFLICT',
      'Could not allocate a hunt code — please try again.',
    );
  }
}
