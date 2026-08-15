import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createReadableAuthMessage, createVercelHandler, parseAllowedOrigins, PostgresVoucherIssuer } from '../api/novagrid/v1.mjs';

const CANONICAL = 'https://novagridx1.vercel.app';
const MOLTLAB = 'https://moltlab.vercel.app';

function request({ origin, method = 'POST', body = { route: 'probe' }, headers = {} }) {
  const bytes = Buffer.from(JSON.stringify(body));
  const req = Readable.from(method === 'POST' ? [bytes] : []);
  req.method = method;
  req.headers = {
    origin,
    ...(method === 'POST' ? { 'content-type': 'application/json', 'content-length': String(bytes.length) } : {}),
    ...headers,
  };
  return req;
}

function response() {
  const headers = new Map();
  return {
    statusCode: 0,
    body: Buffer.alloc(0),
    setHeader(name, value) { headers.set(String(name).toLowerCase(), String(value)); },
    getHeader(name) { return headers.get(String(name).toLowerCase()); },
    end(value = Buffer.alloc(0)) { this.body = Buffer.isBuffer(value) ? value : Buffer.from(String(value)); },
  };
}

function fixture() {
  const configs = [];
  const handler = createVercelHandler({
    loadConfig: () => Object.freeze({ allowedOrigin: CANONICAL, allowedOrigins: Object.freeze([CANONICAL, MOLTLAB]), marker: 'base-config' }),
    createApi: async config => {
      configs.push(config);
      return { handle: async body => ({ status: 'ok', route: body.route, allowedOrigin: config.allowedOrigin }) };
    },
    timeoutMs: 500,
  });
  return { handler, configs };
}

test('canonical and exact MoltLab origins receive independently origin-bound API configs', async () => {
  const { handler, configs } = fixture();
  for (const origin of [CANONICAL, MOLTLAB]) {
    const res = response();
    await handler(request({ origin }), res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.getHeader('access-control-allow-origin'), origin);
    assert.equal(res.getHeader('vary'), 'Origin');
    assert.deepEqual(JSON.parse(res.body), { status: 'ok', route: 'probe', allowedOrigin: origin });
  }
  assert.deepEqual(configs.map(config => config.allowedOrigin), [CANONICAL, MOLTLAB]);
  assert.notEqual(configs[0], configs[1], 'MoltLab must receive a separate immutable origin-bound config');
  assert.equal(configs[0].marker, 'base-config');
  assert.equal(configs[1].marker, 'base-config');
});

test('every unlisted origin fails before API creation and receives no CORS grant', async () => {
  const { handler, configs } = fixture();
  const res = response();
  await handler(request({ origin: 'https://evil.example' }), res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.getHeader('access-control-allow-origin'), undefined);
  assert.equal(JSON.parse(res.body).code, 'origin_forbidden');
  assert.equal(configs.length, 0);
});

test('MoltLab preflight is narrow to POST with content-type and authorization', async () => {
  const { handler, configs } = fixture();
  const res = response();
  await handler(request({
    origin: MOLTLAB,
    method: 'OPTIONS',
    headers: {
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type, authorization',
    },
  }), res);
  assert.equal(res.statusCode, 204);
  assert.equal(res.getHeader('access-control-allow-origin'), MOLTLAB);
  assert.equal(res.getHeader('access-control-allow-methods'), 'POST, OPTIONS');
  assert.equal(res.getHeader('access-control-allow-headers'), 'authorization, content-type');
  assert.equal(res.getHeader('vary'), 'Origin');
  assert.equal(configs.length, 0);
});

test('disallowed preflight method or header fails closed without CORS', async () => {
  for (const headers of [
    { 'access-control-request-method': 'DELETE', 'access-control-request-headers': 'content-type' },
    { 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type, x-untrusted' },
  ]) {
    const { handler, configs } = fixture();
    const res = response();
    await handler(request({ origin: MOLTLAB, method: 'OPTIONS', headers }), res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.getHeader('access-control-allow-origin'), undefined);
    assert.equal(configs.length, 0);
  }
});

test('duplicate Origin headers fail before API creation even if Node coalesces one allowed value', async () => {
  const { handler, configs } = fixture();
  const req = request({ origin: CANONICAL });
  req.rawHeaders = ['Origin', CANONICAL, 'Origin', MOLTLAB, 'Content-Type', 'application/json'];
  const res = response();
  await handler(req, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.getHeader('access-control-allow-origin'), undefined);
  assert.equal(configs.length, 0);
});

test('a nonce message created for one origin cannot be exchanged through the other origin service', async () => {
  const bytes = value => Buffer.alloc(32, value);
  const common = {
    program: bytes(1), state: bytes(2), rulesetHash: bytes(3), buildHash: bytes(4),
    configVersion: 1, challengeTtlSlots: 20n, voucherTtlSlots: 10n,
    authNonceTtlSlots: 10n, signingLeaseSlots: 5n, runSessionTtlSlots: 100n,
    runAccessHmacKey: bytes(5),
  };
  const nonce = {
    nonceId: bytes(6), player: bytes(7), runId: bytes(8), run: bytes(9), nonce: bytes(10),
    wave: 1, expiresAtSlot: 50n, signature: null, challengeId: null,
  };
  nonce.message = createReadableAuthMessage({ config: { ...common, allowedOrigin: CANONICAL }, ...nonce });
  let verified = false;
  let consumed = false;
  const issuer = new PostgresVoucherIssuer({
    store: {
      getAuthNonce: async () => nonce,
      authenticateNonce: async () => { consumed = true; throw new Error('must not consume'); },
    },
    config: { ...common, allowedOrigin: MOLTLAB },
    context: { slot: () => 1n },
    signDigest: () => bytes(11), verifySignature: () => true,
    verifyWalletSignature: () => { verified = true; return true; },
    randomBytes: () => bytes(12), replay: () => ({}),
  });
  await assert.rejects(issuer.authenticateChallenge({ nonceId: nonce.nonceId, signature: Buffer.alloc(64, 13) }), /origin|message/i);
  assert.equal(verified, false, 'foreign-origin message must fail before wallet signature verification');
  assert.equal(consumed, false, 'foreign-origin nonce must never be consumed');
});

test('secondary-origin configuration accepts only one distinct exact HTTPS origin', () => {
  assert.deepEqual(parseAllowedOrigins(CANONICAL), [CANONICAL]);
  assert.deepEqual(parseAllowedOrigins(CANONICAL, MOLTLAB), [CANONICAL, MOLTLAB]);
  for (const value of ['', CANONICAL, 'http://moltlab.vercel.app', 'https://moltlab.vercel.app/path', 'https://*.vercel.app']) {
    assert.throws(() => parseAllowedOrigins(CANONICAL, value));
  }
});
