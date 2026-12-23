import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { EventEmitter } from 'node:events';
import {
  captureBackendException,
  parseSentryDsn,
  scrubSensitive,
  scrubString,
} from './sentry.js';
import { RequestLoggerMiddleware } from './request-logger.middleware.js';

describe('parseSentryDsn', () => {
  it('parses a standard Sentry DSN into envelope endpoint and public key', () => {
    const parsed = parseSentryDsn('https://abc123@o456.ingest.sentry.io/789');
    assert.deepEqual(parsed, {
      publicKey: 'abc123',
      endpoint: 'https://o456.ingest.sentry.io/api/789/envelope/',
    });
  });

  it('returns null when unset or malformed', () => {
    assert.equal(parseSentryDsn(undefined), null);
    assert.equal(parseSentryDsn(''), null);
    assert.equal(parseSentryDsn('not-a-url'), null);
    assert.equal(parseSentryDsn('https://o456.ingest.sentry.io/789'), null);
  });
});

describe('scrubSensitive / scrubString', () => {
  it('redacts passwords, secrets, auth headers, and guestToken recursively', () => {
    const result = scrubSensitive({
      username: 'alice',
      password: 'my-secret-password',
      guestToken: 'abcdef123456',
      headers: {
        authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
        cookie: 'session=xyz',
        'user-agent': 'test-agent',
      },
      nested: {
        refreshToken: 'rt-secret',
        apiKey: 'ak-secret',
        safe: 'hello',
      },
    }) as Record<string, unknown>;

    assert.equal(result.username, 'alice');
    assert.equal(result.password, '[Filtered]');
    assert.equal(result.guestToken, '[Filtered]');
    assert.deepEqual(result.headers, {
      authorization: '[Filtered]',
      cookie: '[Filtered]',
      'user-agent': 'test-agent',
    });
    assert.deepEqual(result.nested, {
      refreshToken: '[Filtered]',
      apiKey: '[Filtered]',
      safe: 'hello',
    });
  });

  it('redacts sensitive query params and bearer tokens in strings', () => {
    assert.equal(
      scrubString('/api/v1/hunts/1/progress?guestToken=deadbeef&page=1'),
      '/api/v1/hunts/1/progress?guestToken=[Filtered]&page=1',
    );
    assert.equal(
      scrubString('Auth header was Bearer super.secret.jwt'),
      'Auth header was Bearer [Filtered]',
    );
  });
});

describe('captureBackendException', () => {
  it('is a no-op when SENTRY_DSN is unset', () => {
    const prev = process.env.SENTRY_DSN;
    delete process.env.SENTRY_DSN;
    try {
      assert.doesNotThrow(() =>
        captureBackendException(new Error('test error'), { requestId: 'req-1' }),
      );
    } finally {
      if (prev !== undefined) process.env.SENTRY_DSN = prev;
    }
  });
});

describe('RequestLoggerMiddleware', () => {
  it('attaches requestId, echoes header, and emits structured JSON with scrubbed path', () => {
    const middleware = new RequestLoggerMiddleware();
    const lines: string[] = [];
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      lines.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;

    const req = {
      method: 'GET',
      originalUrl: '/api/v1/hunts/1/progress?guestToken=secret999',
      url: '/api/v1/hunts/1/progress?guestToken=secret999',
      header: () => 'custom-req-42',
      requestId: undefined as string | undefined,
    };
    const headers: Record<string, string> = {};
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      setHeader(k: string, v: string) {
        headers[k] = v;
      },
    });
    let nextCalled = false;

    try {
      middleware.use(req as never, res as never, () => {
        nextCalled = true;
      });
      res.emit('finish');
    } finally {
      process.stdout.write = origWrite;
    }

    assert.equal(nextCalled, true);
    assert.equal(req.requestId, 'custom-req-42');
    assert.equal(headers['x-request-id'], 'custom-req-42');
    assert.equal(lines.length, 1);

    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    assert.equal(parsed.msg, 'http_request');
    assert.equal(parsed.method, 'GET');
    assert.equal(parsed.path, '/api/v1/hunts/1/progress?guestToken=[Filtered]');
    assert.equal(parsed.status, 200);
    assert.equal(parsed.requestId, 'custom-req-42');
    assert.equal(typeof parsed.durationMs, 'number');
  });
});
