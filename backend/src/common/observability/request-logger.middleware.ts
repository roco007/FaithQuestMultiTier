import { randomUUID } from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { scrubString } from './sentry.js';

export type RequestWithId = Request & { requestId?: string };

const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Structured JSON HTTP request logger middleware.
 *
 * Assigns (or echoes a safe incoming) `x-request-id` header and emits one
 * single-line JSON log containing `method`, `path`, `status`, `durationMs`,
 * and `requestId` when the response finishes. Query parameters carrying
 * secrets (`guestToken`, `token`, `password`, etc.) are redacted.
 */
@Injectable()
export class RequestLoggerMiddleware implements NestMiddleware {
  use(req: RequestWithId, res: Response, next: NextFunction): void {
    const incomingId = req.header('x-request-id')?.trim();
    const requestId =
      incomingId && SAFE_REQUEST_ID_RE.test(incomingId) ? incomingId : randomUUID();

    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    const startedAt = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const rawPath = req.originalUrl || req.url || '/';
      const entry = {
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        msg: 'http_request',
        method: req.method,
        path: scrubString(rawPath),
        status: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
        requestId,
        timestamp: new Date().toISOString(),
      };
      const line = JSON.stringify(entry);
      if (res.statusCode >= 500) {
        process.stderr.write(`${line}\n`);
      } else {
        process.stdout.write(`${line}\n`);
      }
    });

    next();
  }
}
