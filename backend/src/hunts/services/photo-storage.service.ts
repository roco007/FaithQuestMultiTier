import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ApiException } from '../../common/exceptions/api.exception.js';

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const DEFAULT_BUCKET = 'photo-proofs';
const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i;

export interface UploadedPhoto {
  storagePath: string;
  publicUrl: string;
}

/** Validates image magic bytes so spoofed MIME types are rejected before upload. */
function matchesImageMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

/**
 * Env-gated Supabase Storage REST uploader for `PHOTO_PROOF` submissions.
 *
 * Uses native `fetch` (zero extra dependencies). When `SUPABASE_URL` or
 * `SUPABASE_SERVICE_ROLE_KEY` are unset, uploads fail cleanly with 503
 * `STORAGE_NOT_CONFIGURED` so every other hunt feature stays usable.
 */
@Injectable()
export class PhotoStorageService {
  private readonly logger = new Logger(PhotoStorageService.name);

  isConfigured(): boolean {
    return Boolean(
      process.env.SUPABASE_URL?.trim() &&
        process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
    );
  }

  async uploadDataUrl(
    huntId: string,
    participantId: string,
    dataUrl: string,
  ): Promise<UploadedPhoto> {
    const supabaseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || DEFAULT_BUCKET;

    if (!supabaseUrl || !serviceKey) {
      throw new ApiException(
        'STORAGE_NOT_CONFIGURED',
        'Photo uploads are not configured on this server yet (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const match = dataUrl.trim().match(DATA_URL_RE);
    if (!match) {
      throw ApiException.badRequest(
        'VALIDATION_ERROR',
        'Photo must be a base64 JPEG, PNG, or WebP image.',
      );
    }

    const mimeType = match[1].toLowerCase();
    const ext = ALLOWED_MIME_EXT[mimeType];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_PHOTO_BYTES) {
      throw ApiException.badRequest(
        'VALIDATION_ERROR',
        'Photo must be smaller than 5 MB.',
      );
    }
    if (!matchesImageMagicBytes(buffer, mimeType)) {
      throw ApiException.badRequest(
        'VALIDATION_ERROR',
        'Uploaded file does not look like a valid image.',
      );
    }

    const safeHunt = huntId.replace(/[^A-Za-z0-9_-]/g, '');
    const safePart = participantId.replace(/[^A-Za-z0-9_-]/g, '');
    const storagePath = `${safeHunt}/${safePart}/${randomUUID()}.${ext}`;

    const uploadRes = await fetch(
      `${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${storagePath}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': mimeType,
          'x-upsert': 'false',
        },
        body: new Uint8Array(buffer),
      },
    );

    if (!uploadRes.ok) {
      const detail = await uploadRes.text().catch(() => '');
      this.logger.warn(`Supabase Storage upload failed (${uploadRes.status}): ${detail}`);
      throw new ApiException(
        'INTERNAL_SERVER_ERROR',
        'Could not store the photo right now. Please try again.',
        HttpStatus.BAD_GATEWAY,
      );
    }

    // Prefer a 7-day signed URL so private buckets work out of the box.
    let resolvedUrl = `${supabaseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${storagePath}`;
    try {
      const signRes = await fetch(
        `${supabaseUrl}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${storagePath}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${serviceKey}`,
            apikey: serviceKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ expiresIn: 60 * 60 * 24 * 7 }),
        },
      );
      if (signRes.ok) {
        const signed = (await signRes.json()) as { signedURL?: string };
        if (signed.signedURL) {
          resolvedUrl = signed.signedURL.startsWith('http')
            ? signed.signedURL
            : `${supabaseUrl}/storage/v1${signed.signedURL}`;
        }
      }
    } catch {
      // Keep the public URL fallback if signing fails.
    }

    return { storagePath, publicUrl: resolvedUrl };
  }
}
