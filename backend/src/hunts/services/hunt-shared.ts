import type { PrismaService } from '../../prisma/prisma.service.js';
import { ApiException } from '../../common/exceptions/api.exception.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { PhotoSubmissionDto } from '../hunt.mapper.js';

export const UNIQUE_VIOLATION = 'P2002';

/** Shared include: everything `toHuntDto` reads. */
export const HUNT_INCLUDE = {
  creator: { select: { username: true, displayName: true } },
  nodes: { include: { questNode: true } },
  // `id` is needed by `getProgress` (to find the caller's own row); the rest is
  // exactly what `toHuntDto` reads.
  participants: { select: { id: true, userId: true } },
} satisfies Prisma.HuntInclude;

export type HuntWithRelations = Prisma.HuntGetPayload<{ include: typeof HUNT_INCLUDE }>;

/** Shared lookup used by authoring, play, reporting, and read facade methods. */
export async function findHuntOrFail(
  prisma: PrismaService,
  huntId: string,
): Promise<HuntWithRelations> {
  const trimmed = huntId.trim();
  const isShareCode = /^[A-Za-z0-9]{6}$/.test(trimmed);
  const hunt = isShareCode
    ? await prisma.hunt.findUnique({
        where: { shareCode: trimmed.toUpperCase() },
        include: HUNT_INCLUDE,
      })
    : await prisma.hunt.findUnique({
        where: { id: trimmed },
        include: HUNT_INCLUDE,
      });
  if (!hunt) {
    throw ApiException.notFound('NOT_FOUND', 'That hunt does not exist.');
  }
  return hunt;
}

/** Creator-only authorization guard. */
export function assertOwnsHunt(
  creatorId: string,
  userId: string,
  message = "Only the hunt's creator can change it.",
): void {
  if (creatorId !== userId) {
    throw ApiException.forbidden('FORBIDDEN', message);
  }
}

/** `Json?` columns come back as `unknown`; this narrows them to string arrays. */
export function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

/**
 * True when Prisma reported a unique-constraint violation.
 *
 * Shared by every "write, and tolerate losing the race" path — join, and
 * checkpoint writes inside `discover` / photo-proof approval. A collision there
 * always means somebody else got there first and the existing row is correct.
 */
export function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION
  );
}

/** Maps a `PhotoSubmission` row plus participant/stop names to its wire DTO. */
export function toPhotoSubmissionDto(
  row: {
    id: string;
    huntId: string;
    participantId: string;
    nodeId: string;
    publicUrl: string;
    note: string | null;
    status: PhotoSubmissionDto['status'];
    rejectionReason: string | null;
    createdAt: Date;
    reviewedAt: Date | null;
  },
  participant: { teamName: string | null; userId: string | null },
  stopName: string,
): PhotoSubmissionDto {
  return {
    id: row.id,
    huntId: row.huntId,
    participantId: row.participantId,
    teamName: participant.teamName ?? (participant.userId ? 'Player' : 'Guest'),
    isGuest: participant.userId === null,
    nodeId: row.nodeId,
    stopName,
    publicUrl: row.publicUrl,
    note: row.note,
    status: row.status,
    rejectionReason: row.rejectionReason,
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  };
}
