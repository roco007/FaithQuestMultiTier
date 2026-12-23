import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isOriginAllowed,
  isValidCorsEntry,
  parseCorsOrigins,
} from './cors.js';
import { normaliseTarget } from '../../links/short-links.service.js';
import { MAX_TARGET_LENGTH } from '../../links/dto/create-short-link.dto.js';

describe('CORS helpers', () => {
  it('parses comma-separated origins and strips trailing slashes', () => {
    assert.deepEqual(
      parseCorsOrigins('https://a.example.com/, https://*.vercel.app/ ', []),
      ['https://a.example.com', 'https://*.vercel.app'],
    );
    assert.deepEqual(parseCorsOrigins('', ['http://localhost:3000']), [
      'http://localhost:3000',
    ]);
  });

  it('validates exact origins, wildcard subdomains, and "*"', () => {
    assert.equal(isValidCorsEntry('*'), true);
    assert.equal(isValidCorsEntry('http://localhost:3000'), true);
    assert.equal(isValidCorsEntry('https://faith-quest-multi-tier.vercel.app'), true);
    assert.equal(isValidCorsEntry('https://*.vercel.app'), true);
    assert.equal(isValidCorsEntry('https://faith-quest-multi-tier-*.vercel.app'), true);

    assert.equal(isValidCorsEntry('ftp://example.com'), false);
    assert.equal(isValidCorsEntry('https://*'), false);
    assert.equal(isValidCorsEntry('https://example.*'), false);
    assert.equal(isValidCorsEntry('not-an-origin'), false);
  });

  it('matches exact and Vercel preview wildcard origins without suffix spoofing', () => {
    const allowed = [
      'https://faith-quest-multi-tier.vercel.app',
      'https://faith-quest-multi-tier-*.vercel.app',
      'http://localhost:3000',
    ];
    assert.equal(isOriginAllowed('https://faith-quest-multi-tier.vercel.app', allowed), true);
    assert.equal(
      isOriginAllowed('https://faith-quest-multi-tier-git-raj.vercel.app', allowed),
      true,
    );
    assert.equal(isOriginAllowed('http://localhost:3000/', allowed), true);

    assert.equal(
      isOriginAllowed('https://faith-quest-multi-tier-git-raj.vercel.app.evil.com', allowed),
      false,
    );
    assert.equal(isOriginAllowed('https://attacker.example.com', allowed), false);
    assert.equal(isOriginAllowed('https://evil.vercel.app', allowed), false);
  });
});

describe('Short-link normaliseTarget abuse guardrails', () => {
  it('accepts valid FaithQuest invite paths and drops the origin', () => {
    assert.equal(
      normaliseTarget('https://faith-quest-multi-tier.vercel.app/games#join=B2XN7D'),
      '/games#join=B2XN7D',
    );
    assert.equal(
      normaliseTarget('http://localhost:3000/g/2CMDZC'),
      '/g/2CMDZC',
    );
  });

  it('rejects disallowed paths, credentials, control chars, protocols, and oversize payloads', () => {
    assert.throws(() => normaliseTarget('https://evil.example.com/phish'));
    assert.throws(() => normaliseTarget('https://user:pass@example.com/games#join=ABC'));
    assert.throws(() => normaliseTarget('https://example.com/games\r\nInjected: 1'));
    assert.throws(() => normaliseTarget('javascript:alert(1)'));
    assert.throws(() => normaliseTarget('https://example.com//evil.com/games'));
    assert.throws(() => normaliseTarget('https://example.com/games\\evil'));
    assert.throws(() =>
      normaliseTarget(`https://example.com/games#join=${'a'.repeat(MAX_TARGET_LENGTH)}`),
    );
    // Multi-byte UTF-8 under char cap but over byte cap
    assert.throws(() =>
      normaliseTarget(`https://example.com/games#join=${'é'.repeat(25_000)}`),
    );
  });
});
