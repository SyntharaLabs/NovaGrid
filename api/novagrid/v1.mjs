// verifier/serverless-config.mjs
import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { address } from "@solana/addresses";

// verifier/replay.mjs
var COLS = 7;
var ROWS = 6;
var EMPTY = 0;
var PLAYER = 1;
var NOVA = 2;
var ORDER = [3, 2, 4, 1, 5, 0, 6];
function seededRng(seedBytes) {
  if (!(seedBytes instanceof Uint8Array) || seedBytes.length !== 32) throw new TypeError("AI seed must be 32 bytes");
  let a = 2654435769, b = 608135816, c = 3084996962, d = 3735928559;
  for (let i = 0; i < 32; i++) {
    const v = seedBytes[i];
    a = (a ^ v + i << (i & 3) * 8) >>> 0;
    b = Math.imul(b ^ v, 2246822507) >>> 0;
    c = c + Math.imul(v + i, 3266489909) >>> 0;
    d = (d ^ (v + 1) * (i + 17)) >>> 0;
  }
  return () => {
    const t = a + b + d >>> 0;
    d = d + 1 >>> 0;
    a = (b ^ b >>> 9) >>> 0;
    b = c + (c << 3) >>> 0;
    c = (c << 21 | c >>> 11) >>> 0;
    c = c + t >>> 0;
    return t / 4294967296;
  };
}
function difficultyForWave(wave) {
  if (!Number.isSafeInteger(wave) || wave < 1) throw new RangeError("invalid wave");
  const progress = wave - 1;
  if (progress === 0) return Object.freeze({ depth: 1, fumbleChance: 0.8, blockChance: 0.25, winChance: 0.45 });
  return Object.freeze({
    depth: Math.min(5, 1 + Math.floor(progress / 5)),
    fumbleChance: 0.08 + 0.72 * Math.exp(-progress / 18),
    blockChance: 0.25 + 0.73 * (1 - Math.exp(-progress / 18)),
    winChance: 0.45 + 0.54 * (1 - Math.exp(-progress / 18))
  });
}
function board() {
  return Array.from({ length: COLS }, () => Array(ROWS).fill(EMPTY));
}
function rowFor(b, c) {
  for (let r = ROWS - 1; r >= 0; r--) if (b[c][r] === EMPTY) return r;
  return -1;
}
function lineCount(b, c, r, p, dx, dy) {
  let n = 1, x = c + dx, y = r + dy;
  while (x >= 0 && x < COLS && y >= 0 && y < ROWS && b[x][y] === p) {
    n++;
    x += dx;
    y += dy;
  }
  x = c - dx;
  y = r - dy;
  while (x >= 0 && x < COLS && y >= 0 && y < ROWS && b[x][y] === p) {
    n++;
    x -= dx;
    y -= dy;
  }
  return n;
}
function winAt(b, c, r, p) {
  return [[1, 0], [0, 1], [1, 1], [1, -1]].some(([dx, dy]) => lineCount(b, c, r, p, dx, dy) >= 4);
}
function legal(b) {
  return ORDER.filter((c) => rowFor(b, c) >= 0);
}
function hasWinner(b, p) {
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (b[c][r] === p && winAt(b, c, r, p)) return true;
  return false;
}
function evaluate(b, me) {
  const opp = me === PLAYER ? NOVA : PLAYER;
  let s = 0;
  for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) {
    const v = b[c][r];
    if (!v) continue;
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
      const n = lineCount(b, c, r, v, dx, dy);
      if (n >= 4) s += (v === me ? 1 : -1) * 1e5;
      else s += (v === me ? 1 : -1) * ([0, 1, 5, 40][Math.min(n, 3)] || 0);
    }
  }
  return s;
}
function minimax(b, depth, maxing, me, opp, alpha, beta) {
  if (hasWinner(b, me)) return 1e5 + depth;
  if (hasWinner(b, opp)) return -(1e5 + depth);
  const cols = legal(b);
  if (depth === 0 || !cols.length) return evaluate(b, me);
  if (maxing) {
    let value2 = -Infinity;
    for (const c of cols) {
      const r = rowFor(b, c);
      b[c][r] = me;
      value2 = Math.max(value2, minimax(b, depth - 1, false, me, opp, alpha, beta));
      b[c][r] = EMPTY;
      alpha = Math.max(alpha, value2);
      if (alpha >= beta) break;
    }
    return value2;
  }
  let value = Infinity;
  for (const c of cols) {
    const r = rowFor(b, c);
    b[c][r] = opp;
    value = Math.min(value, minimax(b, depth - 1, true, me, opp, alpha, beta));
    b[c][r] = EMPTY;
    beta = Math.min(beta, value);
    if (alpha >= beta) break;
  }
  return value;
}
function winningMove(b, p) {
  for (const c of legal(b)) {
    const r = rowFor(b, c);
    b[c][r] = p;
    const won = winAt(b, c, r, p);
    b[c][r] = EMPTY;
    if (won) return c;
  }
  return -1;
}
function novaMove(b, wave, rng) {
  const difficulty = difficultyForWave(wave), win = winningMove(b, NOVA), block = winningMove(b, PLAYER), cols = legal(b);
  if (!cols.length) return -1;
  if (win >= 0) {
    if (rng() < difficulty.winChance) return win;
    const misses = cols.filter((c) => c !== win);
    return misses.length ? misses[Math.floor(rng() * misses.length)] : win;
  }
  if (block >= 0) {
    if (rng() < difficulty.blockChance) return block;
    const misses = cols.filter((c) => c !== block);
    return misses.length ? misses[Math.floor(rng() * misses.length)] : block;
  }
  if (rng() < difficulty.fumbleChance) return cols[Math.floor(rng() * cols.length)];
  let best = -Infinity, choices = [];
  for (const c of cols) {
    const r = rowFor(b, c);
    b[c][r] = NOVA;
    const v = minimax(b, difficulty.depth - 1, false, NOVA, PLAYER, -Infinity, Infinity);
    b[c][r] = EMPTY;
    if (v > best) {
      best = v;
      choices = [c];
    } else if (v === best) choices.push(c);
  }
  return choices[Math.floor(rng() * choices.length)];
}
function replayNovaGrid({ wave, aiSeed, playerMoves }) {
  if (!Number.isSafeInteger(wave) || wave < 1) throw new RangeError("invalid wave");
  if (!Array.isArray(playerMoves) || playerMoves.length > 21) throw new RangeError("invalid transcript length");
  const b = board(), rng = seededRng(aiSeed), moves = [];
  for (let i = 0; i < playerMoves.length; i++) {
    const c = playerMoves[i];
    if (!Number.isInteger(c) || c < 0 || c >= COLS) throw new RangeError(`illegal player column at ${i}`);
    let r = rowFor(b, c);
    if (r < 0) throw new RangeError(`full player column at ${i}`);
    b[c][r] = PLAYER;
    moves.push(c);
    if (winAt(b, c, r, PLAYER)) {
      if (i !== playerMoves.length - 1) throw new Error("moves after terminal player win");
      return Object.freeze({ winner: "player", board: b.map((x) => Object.freeze([...x])), moves: Object.freeze(moves), playerMoveCount: i + 1, novaMoveCount: i });
    }
    if (!legal(b).length) return Object.freeze({ winner: "draw", board: b.map((x) => Object.freeze([...x])), moves: Object.freeze(moves), playerMoveCount: i + 1, novaMoveCount: i });
    const nc = novaMove(b, wave, rng);
    r = rowFor(b, nc);
    if (r < 0) throw new Error("verifier AI selected illegal column");
    b[nc][r] = NOVA;
    moves.push(nc);
    if (winAt(b, nc, r, NOVA)) {
      if (i !== playerMoves.length - 1) throw new Error("moves after terminal Nova win");
      return Object.freeze({ winner: "nova", board: b.map((x) => Object.freeze([...x])), moves: Object.freeze(moves), playerMoveCount: i + 1, novaMoveCount: i + 1 });
    }
  }
  return Object.freeze({ winner: "incomplete", board: b.map((x) => Object.freeze([...x])), moves: Object.freeze(moves), playerMoveCount: playerMoves.length, novaMoveCount: playerMoves.length });
}
var RULESET_ID = "novagrid-connect4-v3-beginner-ramp";

// verifier/serverless-config.mjs
var STATIC_BYTES = Object.freeze({
  PROGRAM: "program",
  STATE: "state",
  AGI_MINT: "agiMint",
  X1X_MINT: "x1xMint",
  WXNT_MINT: "wxntMint",
  XDEX_PROGRAM: "xdexProgram",
  XDEX_POOL: "xdexPool",
  RULESET_HASH: "rulesetHash",
  BUILD_HASH: "buildHash"
});
var ServerlessConfigError = class extends Error {
  constructor(code) {
    super("Nova Grid verifier configuration is invalid");
    this.code = code;
  }
};
var fail = (code) => {
  throw new ServerlessConfigError(code);
};
function required(lookup, name) {
  const value = lookup(name);
  if (typeof value !== "string" || value.trim() === "") fail(`MISSING_${name}`);
  return value;
}
function canonicalBase64(text, length, name) {
  const bytes = Buffer.from(text, "base64");
  if (bytes.length !== length || bytes.toString("base64") !== text) fail(`INVALID_${name}`);
  return bytes;
}
function positiveInteger(lookup, name) {
  const value = Number(required(lookup, name));
  if (!Number.isSafeInteger(value) || value <= 0) fail(`INVALID_${name}`);
  return value;
}
function databaseUrlRequiresVerifiedTls(text) {
  try {
    const url = new URL(text);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) return false;
    const modes = url.searchParams.getAll("sslmode");
    return modes.length === 1 && ["require", "verify-ca", "verify-full"].includes(modes[0]);
  } catch {
    return false;
  }
}
function httpsOrigin(text) {
  try {
    const url = new URL(text);
    return url.protocol === "https:" && url.hostname && !url.hostname.includes("*") && url.username === "" && url.password === "" && (url.pathname === "" || url.pathname === "/") && !url.search && !url.hash && url.origin === text;
  } catch {
    return false;
  }
}
function parseAllowedOrigins(primary, secondary) {
  if (!httpsOrigin(primary)) fail("INVALID_NOVAGRID_ALLOWED_ORIGIN");
  if (secondary === void 0) return Object.freeze([primary]);
  if (!httpsOrigin(secondary) || secondary === primary) fail("INVALID_NOVAGRID_ALLOWED_ORIGIN_SECONDARY");
  return Object.freeze([primary, secondary]);
}
function loadServerlessConfig(lookup = (name) => process.env[name]) {
  if (lookup("NOVAGRID_API_ENABLED") !== "true") fail("DISABLED");
  const rpcUrl = required(lookup, "X1_RPC_URL");
  try {
    const rpc = new URL(rpcUrl);
    if (rpc.protocol !== "https:") fail("INVALID_X1_RPC_URL");
  } catch {
    fail("INVALID_X1_RPC_URL");
  }
  const expectedGenesis = required(lookup, "X1_EXPECTED_GENESIS");
  try {
    address(expectedGenesis);
  } catch {
    fail("INVALID_X1_EXPECTED_GENESIS");
  }
  const databaseUrl = required(lookup, "DATABASE_URL_UNPOOLED");
  if (!databaseUrlRequiresVerifiedTls(databaseUrl)) fail("INVALID_DATABASE_URL_UNPOOLED");
  const allowedOrigin = required(lookup, "NOVAGRID_ALLOWED_ORIGIN");
  const allowedOrigins = parseAllowedOrigins(allowedOrigin, lookup("NOVAGRID_ALLOWED_ORIGIN_SECONDARY"));
  const verifier = canonicalBase64(required(lookup, "NOVAGRID_VERIFIER_PUBKEY"), 32, "NOVAGRID_VERIFIER_PUBKEY");
  const verifierKeyId = positiveInteger(lookup, "NOVAGRID_VERIFIER_KEY_ID");
  const configVersion = positiveInteger(lookup, "NOVAGRID_CONFIG_VERSION");
  const ruleset = required(lookup, "NOVAGRID_RULESET");
  if (ruleset !== RULESET_ID) fail("INVALID_NOVAGRID_RULESET");
  const challengeTtlSlots = BigInt(positiveInteger(lookup, "NOVAGRID_CHALLENGE_TTL_SLOTS"));
  const voucherTtlSlots = BigInt(positiveInteger(lookup, "NOVAGRID_VOUCHER_TTL_SLOTS"));
  const authNonceTtlSlots = BigInt(positiveInteger(lookup, "NOVAGRID_AUTH_NONCE_TTL_SLOTS"));
  const signingLeaseSlots = BigInt(positiveInteger(lookup, "NOVAGRID_SIGNING_LEASE_SLOTS"));
  const runSessionTtlSlots = BigInt(positiveInteger(lookup, "NOVAGRID_RUN_SESSION_TTL_SLOTS"));
  const runAccessHmacKey = canonicalBase64(required(lookup, "NOVAGRID_RUN_ACCESS_HMAC_KEY_BASE64"), 32, "NOVAGRID_RUN_ACCESS_HMAC_KEY_BASE64");
  if (voucherTtlSlots > challengeTtlSlots) fail("INVALID_NOVAGRID_VOUCHER_TTL_SLOTS");
  const staticConfig = {};
  for (const [envName, property] of Object.entries(STATIC_BYTES)) staticConfig[property] = canonicalBase64(required(lookup, `NOVAGRID_${envName}`), 32, `NOVAGRID_${envName}`);
  let secret;
  try {
    const encoded = required(lookup, "NOVAGRID_VERIFIER_KEYPAIR_BASE64");
    secret = Buffer.from(encoded, "base64");
    if (secret.toString("base64") !== encoded) fail("INVALID_SIGNER");
    const privateKey = createPrivateKey({ key: secret, format: "der", type: "pkcs8" });
    const actual = createPublicKey(privateKey).export({ format: "der", type: "spki" }).subarray(-32);
    if (!actual.equals(verifier)) fail("INVALID_SIGNER");
    return Object.freeze({ rpcUrl, expectedGenesis, databaseUrl, allowedOrigin, allowedOrigins, verifier, verifierKeyId, configVersion, ruleset, challengeTtlSlots, voucherTtlSlots, authNonceTtlSlots, signingLeaseSlots, runSessionTtlSlots, runAccessHmacKey, ...staticConfig, signDigest: (digest) => sign(null, Buffer.from(digest), privateKey) });
  } catch (error) {
    if (error instanceof ServerlessConfigError) throw error;
    fail("INVALID_SIGNER");
  } finally {
    secret?.fill(0);
  }
}

// verifier/production-factory.mjs
import { createPublicKey as createPublicKey3, verify as verify2 } from "node:crypto";

// verifier/postgres-store.mjs
import { createHash, randomBytes as nodeRandomBytes } from "node:crypto";
import pg from "pg";
var { Pool } = pg;
var POSTGRES_MIGRATION = `BEGIN;
SELECT pg_advisory_xact_lock(1313821511, 3);
CREATE TABLE IF NOT EXISTS public.novagrid_auth_nonces (
 nonce_id BYTEA PRIMARY KEY CHECK(octet_length(nonce_id)=32), player BYTEA NOT NULL CHECK(octet_length(player)=32),
 run_id BYTEA NOT NULL CHECK(octet_length(run_id)=32), run BYTEA NOT NULL CHECK(octet_length(run)=32),
 wave BIGINT NOT NULL CHECK(wave>0), nonce BYTEA NOT NULL CHECK(octet_length(nonce)=32), message BYTEA NOT NULL,
 expires_slot NUMERIC(20,0) NOT NULL, signature BYTEA CHECK(signature IS NULL OR octet_length(signature)=64),
 challenge_id BYTEA UNIQUE CHECK(challenge_id IS NULL OR octet_length(challenge_id)=32)
);
CREATE TABLE IF NOT EXISTS public.novagrid_challenges (
 challenge_id BYTEA PRIMARY KEY CHECK(octet_length(challenge_id)=32), player BYTEA NOT NULL CHECK(octet_length(player)=32),
 run_id BYTEA NOT NULL CHECK(octet_length(run_id)=32), run BYTEA NOT NULL CHECK(octet_length(run)=32),
 wave BIGINT NOT NULL CHECK(wave>0), ai_seed BYTEA NOT NULL CHECK(octet_length(ai_seed)=32),
 issued_slot NUMERIC(20,0) NOT NULL, expires_slot NUMERIC(20,0) NOT NULL
);
CREATE TABLE IF NOT EXISTS public.novagrid_voucher_issuances (
 challenge_id BYTEA PRIMARY KEY CHECK(octet_length(challenge_id)=32), kind TEXT NOT NULL CHECK(kind IN ('claim','continue')),
 identity BYTEA NOT NULL UNIQUE CHECK(octet_length(identity)=32), voucher BYTEA NOT NULL, digest BYTEA NOT NULL CHECK(octet_length(digest)=32),
 signature BYTEA CHECK(signature IS NULL OR octet_length(signature)=64), signing_token BYTEA CHECK(signing_token IS NULL OR octet_length(signing_token)=32),
 signing_until NUMERIC(20,0), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.novagrid_challenges
 ADD COLUMN IF NOT EXISTS lifecycle_version SMALLINT NOT NULL DEFAULT 1,
 ADD COLUMN IF NOT EXISTS consumed_outcome TEXT,
 ADD COLUMN IF NOT EXISTS consumed_hash BYTEA,
 ADD COLUMN IF NOT EXISTS consumed_slot NUMERIC(20,0),
 ADD COLUMN IF NOT EXISTS previous_challenge_id BYTEA,
 ADD COLUMN IF NOT EXISTS transition_abandon BOOLEAN NOT NULL DEFAULT FALSE;
DO $migration$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='novagrid_challenge_lifecycle_version_check') THEN
  ALTER TABLE public.novagrid_challenges ADD CONSTRAINT novagrid_challenge_lifecycle_version_check CHECK (lifecycle_version IN (1,2));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='novagrid_challenge_consumed_outcome_check') THEN
  ALTER TABLE public.novagrid_challenges ADD CONSTRAINT novagrid_challenge_consumed_outcome_check CHECK (consumed_outcome IS NULL OR consumed_outcome IN ('claim','continue','free_retry','abandoned'));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='novagrid_challenge_consumed_hash_check') THEN
  ALTER TABLE public.novagrid_challenges ADD CONSTRAINT novagrid_challenge_consumed_hash_check CHECK (consumed_hash IS NULL OR octet_length(consumed_hash)=32);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='novagrid_challenge_previous_id_check') THEN
  ALTER TABLE public.novagrid_challenges ADD CONSTRAINT novagrid_challenge_previous_id_check CHECK (previous_challenge_id IS NULL OR octet_length(previous_challenge_id)=32);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='novagrid_challenge_consumption_shape_check') THEN
  ALTER TABLE public.novagrid_challenges ADD CONSTRAINT novagrid_challenge_consumption_shape_check CHECK (lifecycle_version=1 OR ((consumed_outcome IS NULL AND consumed_hash IS NULL AND consumed_slot IS NULL) OR (consumed_outcome IS NOT NULL AND consumed_hash IS NOT NULL AND consumed_slot IS NOT NULL)));
 END IF;
END $migration$;
ALTER TABLE public.novagrid_auth_nonces DROP CONSTRAINT IF EXISTS novagrid_auth_nonces_run_id_key;
ALTER TABLE public.novagrid_auth_nonces DROP CONSTRAINT IF EXISTS novagrid_auth_nonces_run_key;
ALTER TABLE public.novagrid_challenges DROP CONSTRAINT IF EXISTS novagrid_challenges_run_id_key;
ALTER TABLE public.novagrid_challenges DROP CONSTRAINT IF EXISTS novagrid_challenges_run_key;
CREATE INDEX IF NOT EXISTS novagrid_auth_run_wave_idx ON public.novagrid_auth_nonces (player,run_id,wave);
CREATE INDEX IF NOT EXISTS novagrid_challenge_run_wave_idx ON public.novagrid_challenges (player,run_id,wave);
CREATE UNIQUE INDEX IF NOT EXISTS novagrid_one_active_v2_challenge_per_run ON public.novagrid_challenges (player,run_id) WHERE lifecycle_version = 2 AND consumed_outcome IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS novagrid_one_v2_transition_per_challenge ON public.novagrid_challenges (previous_challenge_id) WHERE lifecycle_version = 2 AND previous_challenge_id IS NOT NULL;
COMMIT;`;
var ReplayConflictError = class extends Error {
  constructor() {
    super("replay conflict");
    this.code = "REPLAY_CONFLICT";
  }
};
var SigningBusyError = class extends Error {
  constructor() {
    super("signing already in progress");
    this.code = "SIGNING_BUSY";
  }
};
var fixed = (value, length, name) => {
  const out = Buffer.from(value);
  if (out.length !== length) throw new TypeError(`${name} must be ${length} bytes`);
  return out;
};
var same = (a, b) => Buffer.from(a).equals(Buffer.from(b));
var challengeValue = (row) => Object.freeze({ challengeId: Buffer.from(row.challenge_id), player: Buffer.from(row.player), runId: Buffer.from(row.run_id), run: Buffer.from(row.run), wave: Number(row.wave), aiSeed: Buffer.from(row.ai_seed), issuedAtSlot: BigInt(row.issued_slot), expiresAtSlot: BigInt(row.expires_slot), lifecycleVersion: Number(row.lifecycle_version ?? 1), consumedOutcome: row.consumed_outcome ?? null, consumedHash: row.consumed_hash && Buffer.from(row.consumed_hash), consumedSlot: row.consumed_slot === null || row.consumed_slot === void 0 ? null : BigInt(row.consumed_slot) });
var nonceValue = (row) => ({ nonceId: Buffer.from(row.nonce_id), player: Buffer.from(row.player), runId: Buffer.from(row.run_id), run: Buffer.from(row.run), wave: Number(row.wave), nonce: Buffer.from(row.nonce), message: Buffer.from(row.message), expiresAtSlot: BigInt(row.expires_slot), signature: row.signature && Buffer.from(row.signature), challengeId: row.challenge_id && Buffer.from(row.challenge_id) });
function rowValue(row) {
  return { challengeId: Buffer.from(row.challenge_id), kind: row.kind, identity: Buffer.from(row.identity), voucher: Buffer.from(row.voucher), digest: Buffer.from(row.digest), signature: row.signature && Buffer.from(row.signature), leaseToken: row.signing_token && Buffer.from(row.signing_token), signingUntil: row.signing_until === null ? null : BigInt(row.signing_until) };
}
function exact(row, value) {
  return same(row.challenge_id, value.challengeId) && row.kind === value.kind && same(row.identity, value.identity) && same(row.voucher, value.voucher) && same(row.digest, value.digest);
}
function lockKey(domain, value) {
  const prefix = createHash("sha256").update("novagrid-postgres-lock-v1").update(domain).update(value).digest().subarray(0, 8);
  return prefix.readBigInt64BE().toString();
}
function postgresConnectionOptions(databaseUrl, { ca } = {}) {
  if (!databaseUrlRequiresVerifiedTls(databaseUrl)) throw new Error("PostgreSQL TLS policy failed");
  const url = new URL(databaseUrl);
  url.search = "";
  return { connectionString: url.toString().replace(/\/$/, url.pathname === "/" ? "" : "/"), ssl: { rejectUnauthorized: true, ...ca ? { ca } : {} }, query_timeout: 15e3, connectionTimeoutMillis: 15e3, idleTimeoutMillis: 1e4, max: 5 };
}
var PostgresIssuanceStore = class {
  constructor({ databaseUrl, pool, ca, initialize = true, randomBytes = nodeRandomBytes } = {}) {
    if (!pool && !databaseUrl) throw new TypeError("databaseUrl required");
    this.pool = pool ?? new Pool(postgresConnectionOptions(databaseUrl, { ca }));
    this.randomBytes = randomBytes;
    this.ready = initialize ? this.#migrate() : Promise.resolve();
  }
  async #migrate() {
    const client = await this.pool.connect();
    try {
      await client.query(POSTGRES_MIGRATION);
    } finally {
      client.release();
    }
  }
  async close() {
    await this.pool.end?.();
  }
  async insertAuthNonce(value) {
    await this.ready;
    try {
      await this.pool.query(`INSERT INTO public.novagrid_auth_nonces (nonce_id,player,run_id,run,wave,nonce,message,expires_slot) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [fixed(value.nonceId, 32, "nonceId"), fixed(value.player, 32, "player"), fixed(value.runId, 32, "runId"), fixed(value.run, 32, "run"), value.wave, fixed(value.nonce, 32, "nonce"), Buffer.from(value.message), BigInt(value.expiresAtSlot).toString()]);
      return true;
    } catch (error) {
      if (error?.code === "23505") return false;
      throw error;
    }
  }
  async getAuthNonce(nonceId) {
    await this.ready;
    const r = await this.pool.query("SELECT * FROM public.novagrid_auth_nonces WHERE nonce_id=$1", [fixed(nonceId, 32, "nonceId")]);
    return r.rows[0] ? nonceValue(r.rows[0]) : null;
  }
  async authenticateNonce({ nonceId, signature, now, challengeId, aiSeed, challengeExpires }) {
    await this.ready;
    const id = fixed(nonceId, 32, "nonceId"), sig = fixed(signature, 64, "signature");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock($1)", [lockKey("nonce", id)]);
      const found = await client.query("SELECT * FROM public.novagrid_auth_nonces WHERE nonce_id=$1 FOR UPDATE", [id]);
      const nonce = found.rows[0];
      if (!nonce) throw new Error("unknown auth nonce");
      if (nonce.signature) {
        if (!same(nonce.signature, sig)) throw new Error("auth nonce already consumed");
        const c2 = await client.query("SELECT * FROM public.novagrid_challenges WHERE challenge_id=$1", [nonce.challenge_id]);
        await client.query("COMMIT");
        return challengeValue(c2.rows[0]);
      }
      if (BigInt(now) > BigInt(nonce.expires_slot)) throw new Error("auth nonce expired");
      await client.query(`INSERT INTO public.novagrid_challenges (challenge_id,player,run_id,run,wave,ai_seed,issued_slot,expires_slot,lifecycle_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,2)`, [fixed(challengeId, 32, "challengeId"), nonce.player, nonce.run_id, nonce.run, nonce.wave, fixed(aiSeed, 32, "aiSeed"), BigInt(now).toString(), BigInt(challengeExpires).toString()]);
      await client.query("UPDATE public.novagrid_auth_nonces SET signature=$2,challenge_id=$3 WHERE nonce_id=$1", [id, sig, challengeId]);
      await client.query("COMMIT");
      const c = await this.pool.query("SELECT * FROM public.novagrid_challenges WHERE challenge_id=$1", [challengeId]);
      return challengeValue(c.rows[0]);
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
      }
      throw error;
    } finally {
      client.release();
    }
  }
  async getChallenge(challengeId) {
    await this.ready;
    const r = await this.pool.query("SELECT * FROM public.novagrid_challenges WHERE challenge_id=$1", [fixed(challengeId, 32, "challengeId")]);
    if (!r.rows[0]) throw new Error("challenge missing");
    return challengeValue(r.rows[0]);
  }
  async createWaveChallenge({ player, runId, previousChallengeId, wave, abandon, challengeId, aiSeed, now, expiresAtSlot }) {
    await this.ready;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock($1)", [lockKey("run", Buffer.concat([fixed(player, 32, "player"), fixed(runId, 32, "runId")]))]);
      const previous = fixed(previousChallengeId, 32, "previousChallengeId"), found = await client.query("SELECT * FROM public.novagrid_challenges WHERE challenge_id=$1 FOR UPDATE", [previous]);
      const prior = found.rows[0];
      if (!prior || !same(prior.player, player) || !same(prior.run_id, runId) || Number(prior.lifecycle_version) !== 2) throw new Error("previous challenge mismatch");
      const transitioned = await client.query("SELECT * FROM public.novagrid_challenges WHERE player=$1 AND run_id=$2 AND previous_challenge_id=$3 LIMIT 1", [player, runId, previous]);
      if (transitioned.rows[0]) {
        const row = transitioned.rows[0];
        if (Number(row.wave) !== wave || Boolean(row.transition_abandon) !== Boolean(abandon)) throw new ReplayConflictError();
        await client.query("COMMIT");
        return challengeValue(row);
      }
      if (BigInt(now) > BigInt(prior.expires_slot) && prior.consumed_outcome === null) throw new Error("challenge expired");
      if (abandon && prior.consumed_outcome !== null) throw new Error("cannot abandon consumed challenge");
      if (abandon) await client.query(`UPDATE public.novagrid_challenges SET consumed_outcome='abandoned',consumed_hash=$2,consumed_slot=$3 WHERE challenge_id=$1 AND consumed_outcome IS NULL`, [prior.challenge_id, createHash("sha256").update("NOVAGRID_ABANDON_V1").update(prior.challenge_id).digest(), BigInt(now).toString()]);
      const outcome = prior.consumed_outcome ?? (abandon ? "abandoned" : null), expected = outcome === "claim" ? Number(prior.wave) + 1 : Number(prior.wave);
      if (!outcome || wave !== expected) throw new Error("invalid wave sequence");
      if (Number(prior.wave) >= 100 && outcome === "claim") throw Object.assign(new Error("run complete"), { code: "RUN_COMPLETE" });
      const active = await client.query("SELECT challenge_id FROM public.novagrid_challenges WHERE player=$1 AND run_id=$2 AND lifecycle_version=2 AND consumed_outcome IS NULL LIMIT 1", [player, runId]);
      if (active.rows.length) throw new ReplayConflictError();
      const inserted = await client.query(`INSERT INTO public.novagrid_challenges (challenge_id,player,run_id,run,wave,ai_seed,issued_slot,expires_slot,lifecycle_version,previous_challenge_id,transition_abandon) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,2,$9,$10) RETURNING *`, [fixed(challengeId, 32, "challengeId"), player, runId, prior.run, wave, fixed(aiSeed, 32, "aiSeed"), BigInt(now).toString(), BigInt(expiresAtSlot).toString(), previous, Boolean(abandon)]);
      await client.query("COMMIT");
      return challengeValue(inserted.rows[0]);
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
      }
      throw error;
    } finally {
      client.release();
    }
  }
  async consumeChallenge({ challengeId, outcome, transcriptHash: hash, now }) {
    await this.ready;
    const id = fixed(challengeId, 32, "challengeId"), digest = fixed(hash, 32, "transcriptHash");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock($1)", [lockKey("challenge", id)]);
      const found = await client.query("SELECT * FROM public.novagrid_challenges WHERE challenge_id=$1 FOR UPDATE", [id]);
      const row = found.rows[0];
      if (!row) throw new Error("challenge missing");
      if (Number(row.lifecycle_version) !== 2) throw Object.assign(new Error("upgrade required"), { code: "UPGRADE_REQUIRED" });
      if (row.consumed_outcome) {
        if (row.consumed_outcome !== outcome || !same(row.consumed_hash, digest)) throw new ReplayConflictError();
        await client.query("COMMIT");
        return { status: "existing", challenge: challengeValue(row) };
      }
      if (BigInt(now) > BigInt(row.expires_slot)) throw new Error("challenge expired");
      await client.query("UPDATE public.novagrid_challenges SET consumed_outcome=$2,consumed_hash=$3,consumed_slot=$4 WHERE challenge_id=$1", [id, outcome, digest, BigInt(now).toString()]);
      await client.query("COMMIT");
      return { status: "consumed", challenge: challengeValue({ ...row, consumed_outcome: outcome, consumed_hash: digest, consumed_slot: now }) };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
      }
      throw error;
    } finally {
      client.release();
    }
  }
  async getIssuance(challengeId) {
    await this.ready;
    const r = await this.pool.query("SELECT challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until FROM public.novagrid_voucher_issuances WHERE challenge_id=$1", [fixed(challengeId, 32, "challengeId")]);
    return r.rows[0] ? rowValue(r.rows[0]) : null;
  }
  async consumeAndPrepareIssuance({ challengeId, outcome, transcriptHash: hash, prepared, now, leaseSlots }) {
    await this.ready;
    const id = fixed(challengeId, 32, "challengeId"), transcript = fixed(hash, 32, "transcriptHash"), identity = fixed(prepared.identity, 32, "identity"), digest = fixed(prepared.digest, 32, "digest"), voucher = Buffer.from(prepared.voucher), slot = BigInt(now), lease = BigInt(leaseSlots);
    if (prepared.kind !== outcome || !["claim", "continue"].includes(outcome) || !same(prepared.challengeId, id) || voucher.length === 0) throw new TypeError("invalid prepared issuance");
    if (slot <= 0n || lease <= 0n) throw new RangeError("invalid lease");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const key of [lockKey("challenge", id), lockKey("identity", identity)].sort()) await client.query("SELECT pg_advisory_xact_lock($1)", [key]);
      const found = await client.query("SELECT * FROM public.novagrid_challenges WHERE challenge_id=$1 FOR UPDATE", [id]), challenge = found.rows[0];
      if (!challenge) throw new Error("challenge missing");
      if (Number(challenge.lifecycle_version) !== 2) throw Object.assign(new Error("upgrade required"), { code: "UPGRADE_REQUIRED" });
      if (challenge.consumed_outcome) {
        if (challenge.consumed_outcome !== outcome || !same(challenge.consumed_hash, transcript)) throw new ReplayConflictError();
        const existing = await client.query("SELECT challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until FROM public.novagrid_voucher_issuances WHERE challenge_id=$1 LIMIT 1", [id]), row = existing.rows[0];
        if (!row) throw new Error("atomic issuance invariant failed");
        if (row.signature) {
          await client.query("COMMIT");
          return { status: "existing", row: rowValue(row) };
        }
        if (row.signing_token && BigInt(row.signing_until) >= slot) throw new SigningBusyError();
        const token2 = fixed(this.randomBytes(32), 32, "leaseToken"), updated = await client.query("UPDATE public.novagrid_voucher_issuances SET signing_token=$2,signing_until=$3 WHERE challenge_id=$1 AND signature IS NULL RETURNING challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until", [id, token2, (slot + lease).toString()]);
        await client.query("COMMIT");
        return { status: "leased", row: rowValue(updated.rows[0]) };
      }
      if (slot > BigInt(challenge.expires_slot)) throw new Error("challenge expired");
      const collision = await client.query("SELECT challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until FROM public.novagrid_voucher_issuances WHERE challenge_id=$1 OR identity=$2 LIMIT 1", [id, identity]);
      if (collision.rows[0]) throw new ReplayConflictError();
      const token = fixed(this.randomBytes(32), 32, "leaseToken"), inserted = await client.query("INSERT INTO public.novagrid_voucher_issuances (challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until) VALUES ($1,$2,$3,$4,$5,NULL,$6,$7) RETURNING challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until", [id, outcome, identity, voucher, digest, token, (slot + lease).toString()]);
      await client.query("UPDATE public.novagrid_challenges SET consumed_outcome=$2,consumed_hash=$3,consumed_slot=$4 WHERE challenge_id=$1", [id, outcome, transcript, slot.toString()]);
      await client.query("COMMIT");
      return { status: "leased", row: rowValue(inserted.rows[0]) };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
      }
      throw error;
    } finally {
      client.release();
    }
  }
  async prepareAndLease(value) {
    await this.ready;
    const challengeId = fixed(value.challengeId, 32, "challengeId"), identity = fixed(value.identity, 32, "identity"), digest = fixed(value.digest, 32, "digest"), voucher = Buffer.from(value.voucher);
    if (!["claim", "continue"].includes(value.kind) || voucher.length === 0) throw new TypeError("invalid prepared issuance");
    const now = BigInt(value.now), leaseSlots = BigInt(value.leaseSlots);
    if (now <= 0n || leaseSlots <= 0n) throw new RangeError("invalid lease");
    const prepared = { ...value, challengeId, identity, digest, voucher };
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      for (const key of [lockKey("challenge", challengeId), lockKey("identity", identity)].sort()) await client.query("SELECT pg_advisory_xact_lock($1)", [key]);
      const found = await client.query(`SELECT challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until FROM public.novagrid_voucher_issuances WHERE challenge_id=$1 OR identity=$2 LIMIT 1`, [challengeId, identity]);
      const row = found.rows[0];
      if (row) {
        if (!exact(row, prepared)) throw new ReplayConflictError();
        if (row.signature) {
          await client.query("COMMIT");
          return { status: "existing", row: rowValue(row) };
        }
        if (row.signing_token && BigInt(row.signing_until) >= now) throw new SigningBusyError();
        const token2 = fixed(this.randomBytes(32), 32, "leaseToken");
        const updated = await client.query(`UPDATE public.novagrid_voucher_issuances SET signing_token=$2,signing_until=$3 WHERE challenge_id=$1 AND signature IS NULL RETURNING challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until`, [challengeId, token2, (now + leaseSlots).toString()]);
        await client.query("COMMIT");
        return { status: "leased", row: rowValue(updated.rows[0]) };
      }
      const token = fixed(this.randomBytes(32), 32, "leaseToken");
      const inserted = await client.query(`INSERT INTO public.novagrid_voucher_issuances (challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until) VALUES ($1,$2,$3,$4,$5,NULL,$6,$7) RETURNING challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until`, [challengeId, value.kind, identity, voucher, digest, token, (now + leaseSlots).toString()]);
      await client.query("COMMIT");
      return { status: "leased", row: rowValue(inserted.rows[0]) };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
      }
      throw error;
    } finally {
      client.release();
    }
  }
  async commitSignature({ challengeId, leaseToken, signature }) {
    await this.ready;
    const result = await this.pool.query(`UPDATE public.novagrid_voucher_issuances SET signature=$3,signing_token=NULL,signing_until=NULL WHERE challenge_id=$1 AND signing_token=$2 AND signature IS NULL RETURNING challenge_id,kind,identity,voucher,digest,signature,signing_token,signing_until`, [fixed(challengeId, 32, "challengeId"), fixed(leaseToken, 32, "leaseToken"), fixed(signature, 64, "signature")]);
    if (result.rows.length !== 1) throw new Error("stale signer lease cannot commit");
    return rowValue(result.rows[0]);
  }
  async releaseLease({ challengeId, leaseToken }) {
    await this.ready;
    await this.pool.query(`UPDATE public.novagrid_voucher_issuances SET signing_token=NULL,signing_until=NULL WHERE challenge_id=$1 AND signing_token=$2 AND signature IS NULL`, [fixed(challengeId, 32, "challengeId"), fixed(leaseToken, 32, "leaseToken")]);
  }
};

// verifier/postgres-voucher-issuer.mjs
import { randomBytes as nodeRandomBytes2 } from "node:crypto";

// verifier/auth-message.mjs
import { createHash as createHash2 } from "node:crypto";
var DOMAIN = Buffer.from("NOVAGRID_AUTH_V2", "ascii");
var alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function fixed2(value, length, name) {
  const out = Buffer.from(value ?? []);
  if (out.length !== length) throw new TypeError(`${name} must be ${length} bytes`);
  return out;
}
function positiveU64(value, name) {
  const out = BigInt(value);
  if (out <= 0n || out > 0xffffffffffffffffn) throw new RangeError(`${name} must be a positive u64`);
  return out;
}
function base58(bytes) {
  const input2 = Buffer.from(bytes);
  let number = BigInt(`0x${input2.toString("hex")}`), out = "";
  while (number) {
    out = alphabet[Number(number % 58n)] + out;
    number /= 58n;
  }
  for (const byte of input2) {
    if (byte) break;
    out = `1${out}`;
  }
  return out || "1";
}
function u64le(value) {
  const out = Buffer.alloc(8);
  out.writeBigUInt64LE(value);
  return out;
}
function exactHttpsOrigin(value) {
  if (typeof value !== "string") throw new TypeError("allowedOrigin must be an exact HTTPS origin");
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.origin !== value || url.pathname !== "/" || url.search || url.hash || url.username || url.password) throw new Error();
  } catch {
    throw new TypeError("allowedOrigin must be an exact HTTPS origin");
  }
  return value;
}
function createReadableAuthMessage({ config, player, runId, run, nonceId, nonce, wave, expiresAtSlot }) {
  if (!config) throw new TypeError("config required");
  const program = fixed2(config.program, 32, "program"), state = fixed2(config.state, 32, "state");
  const playerBytes = fixed2(player, 32, "player"), runIdBytes = fixed2(runId, 32, "runId"), runBytes = fixed2(run, 32, "run");
  const nonceIdBytes = fixed2(nonceId, 32, "nonceId"), nonceBytes = fixed2(nonce, 32, "nonce");
  if (!Number.isSafeInteger(wave) || wave < 1) throw new RangeError("wave must be a positive safe integer");
  const expiry = positiveU64(expiresAtSlot, "expiresAtSlot"), origin = exactHttpsOrigin(config.allowedOrigin), originBytes = Buffer.from(origin, "utf8");
  const originLength = Buffer.alloc(4);
  originLength.writeUInt32BE(originBytes.length);
  const challenge = createHash2("sha256").update(DOMAIN).update(Buffer.from([0])).update(originLength).update(originBytes).update(program).update(state).update(playerBytes).update(runIdBytes).update(runBytes).update(nonceIdBytes).update(nonceBytes).update(u64le(BigInt(wave))).update(u64le(expiry)).digest("base64url");
  const message = [
    "Nova Grid authentication v2",
    `Origin: ${origin}`,
    "Network: X1 Mainnet",
    `Wallet: ${base58(playerBytes)}`,
    "Purpose: Start or resume a verified rewarded game",
    `Wave: ${wave}`,
    `Expires at X1 slot: ${expiry}`,
    `Challenge: ${challenge}`
  ].join("\n");
  return Buffer.from(message, "utf8");
}

// verifier/voucher.mjs
import { createHash as createHash3 } from "node:crypto";

// verifier/economics.mjs
var TOKEN_DECIMALS = 9n;
var TOKEN_SCALE = 10n ** TOKEN_DECIMALS;
var AGI_BURN_PER_WAVE = 10n * TOKEN_SCALE;
var X1X_MINT_PER_WAVE = 100n * TOKEN_SCALE;
var U64_MAX = (1n << 64n) - 1n;
function waveAmounts(wave) {
  const n = typeof wave === "bigint" ? wave : BigInt(wave);
  if (n <= 0n) throw new RangeError("wave must be positive");
  const agiBurn = n * AGI_BURN_PER_WAVE;
  const x1xMint = n * X1X_MINT_PER_WAVE;
  if (agiBurn > U64_MAX || x1xMint > U64_MAX) throw new RangeError("wave amount exceeds u64");
  return { wave: n, agiBurn, x1xMint };
}

// verifier/voucher.mjs
var VOUCHER_DOMAIN = Buffer.from("NOVAGRID_CLAIM_V1", "ascii");
var VOUCHER_BYTES = 413;
var U32_MAX = (1n << 32n) - 1n;
var U64_MAX2 = (1n << 64n) - 1n;
function fixed32(name, v) {
  const b = Buffer.from(v);
  if (b.length !== 32) throw new TypeError(`${name} must be 32 bytes`);
  return b;
}
function uintLE(name, v, bytes, max) {
  const n = BigInt(v);
  if (n < 0n || n > max) throw new RangeError(name);
  const b = Buffer.alloc(bytes);
  if (bytes === 4) b.writeUInt32LE(Number(n));
  else b.writeBigUInt64LE(n);
  return b;
}
var u32 = (v) => uintLE("u32", v, 4, U32_MAX);
var u64 = (v) => uintLE("u64", v, 8, U64_MAX2);
function voucherDigest(v) {
  return createHash3("sha256").update(encodeClaimVoucher(v)).digest();
}
function transcriptHash({ ruleset, buildHash, aiSeed, playerMoves }) {
  const h = createHash3("sha256");
  h.update(Buffer.from(ruleset, "utf8"));
  h.update(Buffer.from([0]));
  h.update(fixed32("buildHash", buildHash));
  h.update(fixed32("aiSeed", aiSeed));
  h.update(Buffer.from(playerMoves));
  return h.digest();
}
function encodeClaimVoucher(v) {
  const amounts = waveAmounts(v.wave);
  if (BigInt(v.agiBurn) !== amounts.agiBurn || BigInt(v.x1xMintAmount) !== amounts.x1xMint) throw new Error("economic mismatch");
  const issued2 = BigInt(v.issuedAtSlot), expires = BigInt(v.expiresAtSlot);
  if (issued2 <= 0n || expires <= issued2) throw new Error("invalid voucher lifetime");
  const parts = [
    VOUCHER_DOMAIN,
    fixed32("program", v.program),
    fixed32("state", v.state),
    fixed32("player", v.player),
    fixed32("verifier", v.verifier),
    fixed32("agiMint", v.agiMint),
    fixed32("x1xMint", v.x1xMint),
    fixed32("runId", v.runId),
    u32(v.configVersion),
    u64(v.wave),
    u64(v.agiBurn),
    u64(v.x1xMintAmount),
    fixed32("rulesetHash", v.rulesetHash),
    fixed32("buildHash", v.buildHash),
    fixed32("transcriptHash", v.transcriptHash),
    fixed32("claimId", v.claimId),
    u64(issued2),
    u64(expires)
  ];
  const out = Buffer.concat(parts);
  if (out.length !== VOUCHER_BYTES) throw new Error(`voucher length ${out.length}`);
  return out;
}

// verifier/continue.mjs
import { createHash as createHash4 } from "node:crypto";
var U64_MAX3 = (1n << 64n) - 1n;
var U32_MAX2 = (1n << 32n) - 1n;
var CONTINUE_VOUCHER_DOMAIN = Buffer.from("NOVAGRID_CONTINUE_V1", "ascii");
var CONTINUE_VOUCHER_BYTES = 464;
var CONTINUE_XNT_RAW = 50000000n;
var XDEX_FEE_NUMERATOR = 9975n;
var XDEX_FEE_DENOMINATOR = 10000n;
var CONTINUE_MIN_OUT_NUMERATOR = 95n;
var CONTINUE_MIN_OUT_DENOMINATOR = 100n;
var CONTINUE_ADDRESSES = Object.freeze({
  wxntMint: "So11111111111111111111111111111111111111112",
  xdexProgram: "sEsYH97wqmfnkzHedjNcw3zyJdPvUmsa9AixhS4b4fN",
  pool: "4sn8oCQWPikDxBkyRdd1S6bJ24oYjGF16aR7ZqCSXy4v",
  ammConfig: "2eFPWosizV6nSAGeSvi5tRgXLoqhjnSesra23ALA248c",
  xntVault: "FSxoLLMasBzDnqPDU7VzKXDmfp34cKJxXQsoXQEvwECf",
  agiVault: "ELG1JmpJETYxZCwFBesCrpJDukfrMmND3gKtVnsKtMgi",
  observation: "CHobHjvibk3Tja3MfWEkVdzbJg8pDxFqh8qJ7WSUUXM4"
});
function checkedU64(value, name) {
  if (typeof value !== "bigint" || value <= 0n || value > U64_MAX3) {
    throw new RangeError(`${name} must be a positive u64`);
  }
  return value;
}
function continueQuote(reserveInRaw, reserveOutRaw) {
  const reserveIn = checkedU64(reserveInRaw, "reserveInRaw");
  const reserveOut = checkedU64(reserveOutRaw, "reserveOutRaw");
  const amountInAfterFee = CONTINUE_XNT_RAW * XDEX_FEE_NUMERATOR / XDEX_FEE_DENOMINATOR;
  const expectedAgi = reserveOut * amountInAfterFee / (reserveIn + amountInAfterFee);
  const minAgiOut = expectedAgi * CONTINUE_MIN_OUT_NUMERATOR / CONTINUE_MIN_OUT_DENOMINATOR;
  checkedU64(expectedAgi, "expectedAgi");
  checkedU64(minAgiOut, "minAgiOut");
  return Object.freeze({
    xntIn: CONTINUE_XNT_RAW,
    amountInAfterFee,
    expectedAgi,
    minAgiOut,
    agiBurn: minAgiOut
  });
}
function fixed322(value, name) {
  const bytes = Buffer.from(value);
  if (bytes.length !== 32) throw new TypeError(`${name} must be 32 bytes`);
  return bytes;
}
function uintLE2(value, bytes, max, name) {
  const n = BigInt(value);
  if (n < 0n || n > max) throw new RangeError(name);
  const out = Buffer.alloc(bytes);
  if (bytes === 4) out.writeUInt32LE(Number(n));
  else out.writeBigUInt64LE(n);
  return out;
}
function encodeContinueVoucher(voucher) {
  if (BigInt(voucher.xntIn) !== CONTINUE_XNT_RAW) throw new Error("Continue XNT input mismatch");
  if (BigInt(voucher.minAgiOut) <= 0n || BigInt(voucher.agiBurn) !== BigInt(voucher.minAgiOut)) {
    throw new Error("Continue AGI burn mismatch");
  }
  const issued2 = BigInt(voucher.issuedAtSlot);
  const expires = BigInt(voucher.expiresAtSlot);
  if (issued2 <= 0n || expires <= issued2) throw new Error("invalid Continue voucher lifetime");
  const out = Buffer.concat([
    CONTINUE_VOUCHER_DOMAIN,
    fixed322(voucher.program, "program"),
    fixed322(voucher.state, "state"),
    fixed322(voucher.run, "run"),
    fixed322(voucher.player, "player"),
    fixed322(voucher.verifier, "verifier"),
    fixed322(voucher.agiMint, "agiMint"),
    fixed322(voucher.wxntMint, "wxntMint"),
    fixed322(voucher.xdexProgram, "xdexProgram"),
    fixed322(voucher.xdexPool, "xdexPool"),
    fixed322(voucher.runId, "runId"),
    uintLE2(voucher.configVersion, 4, U32_MAX2, "configVersion"),
    uintLE2(voucher.wave, 8, U64_MAX3, "wave"),
    uintLE2(voucher.continueIndex, 8, U64_MAX3, "continueIndex"),
    uintLE2(voucher.xntIn, 8, U64_MAX3, "xntIn"),
    uintLE2(voucher.minAgiOut, 8, U64_MAX3, "minAgiOut"),
    uintLE2(voucher.agiBurn, 8, U64_MAX3, "agiBurn"),
    fixed322(voucher.transcriptHash, "transcriptHash"),
    fixed322(voucher.continueId, "continueId"),
    uintLE2(issued2, 8, U64_MAX3, "issuedAtSlot"),
    uintLE2(expires, 8, U64_MAX3, "expiresAtSlot")
  ]);
  if (out.length !== CONTINUE_VOUCHER_BYTES) throw new Error(`Continue voucher length ${out.length}`);
  return out;
}
function continueVoucherDigest(voucher) {
  return createHash4("sha256").update(encodeContinueVoucher(voucher)).digest();
}

// verifier/postgres-issuer.mjs
var fixed3 = (value, length, name) => {
  const out = Buffer.from(value);
  if (out.length !== length) throw new TypeError(`${name} must be ${length} bytes`);
  return out;
};
async function issuePreparedOnce({ store, prepared, consumption, now, leaseSlots, signDigest, verifySignature, busyRetryMs = 20, maxBusyWaitMs = 2e3 }) {
  const prepare = consumption ? (value) => store.consumeAndPrepareIssuance({ ...consumption, challengeId: prepared.challengeId, prepared, ...value }) : (value) => store.prepareAndLease({ ...prepared, ...value });
  if (!store || typeof (consumption ? store.consumeAndPrepareIssuance : store.prepareAndLease) !== "function") throw new TypeError("PostgreSQL store required");
  if (typeof signDigest !== "function" || typeof verifySignature !== "function") throw new TypeError("signer policy required");
  const deadline = Date.now() + maxBusyWaitMs;
  let outcome;
  for (; ; ) {
    try {
      outcome = await prepare({ now, leaseSlots });
      break;
    } catch (error) {
      if (error?.code !== "SIGNING_BUSY" || Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, busyRetryMs));
    }
  }
  if (outcome.status === "existing") return outcome.row;
  if (outcome.status !== "leased" || !outcome.row?.leaseToken) throw new Error("durable preparation failed");
  const { row } = outcome;
  let signature;
  try {
    signature = fixed3(await signDigest(Buffer.from(row.digest)), 64, "signature");
    if (!await verifySignature(Buffer.from(row.digest), signature)) throw new Error("signer returned invalid signature");
  } catch (error) {
    await store.releaseLease({ challengeId: row.challengeId, leaseToken: row.leaseToken });
    throw error;
  }
  return store.commitSignature({ challengeId: row.challengeId, leaseToken: row.leaseToken, signature });
}

// verifier/run-access-token.mjs
import { createHmac, timingSafeEqual } from "node:crypto";
var DOMAIN2 = Buffer.from("NOVAGRID_RUN_ACCESS_V1", "ascii");
var fixed323 = (value, name) => {
  const out = Buffer.from(value);
  if (out.length !== 32) throw new TypeError(`${name} must be 32 bytes`);
  return out;
};
var u642 = (value) => {
  const n = BigInt(value);
  if (n < 0n || n > 0xffffffffffffffffn) throw new RangeError("slot out of range");
  const out = Buffer.alloc(8);
  out.writeBigUInt64LE(n);
  return out;
};
var part = (value) => {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(String(value), "utf8");
  const length = Buffer.alloc(4);
  length.writeUInt32LE(bytes.length);
  return Buffer.concat([length, bytes]);
};
function input(value) {
  return Buffer.concat([DOMAIN2, part(value.allowedOrigin), fixed323(value.program, "program"), fixed323(value.state, "state"), u642(value.configVersion), fixed323(value.rulesetHash, "rulesetHash"), fixed323(value.buildHash, "buildHash"), fixed323(value.nonceId, "nonceId"), fixed323(value.player, "player"), fixed323(value.runId, "runId"), fixed323(value.run, "run"), fixed323(value.initialChallengeId, "initialChallengeId"), u642(value.sessionExpiresAtSlot)]);
}
function mac(value) {
  return createHmac("sha256", fixed323(value.key, "run access HMAC key")).update(input(value)).digest();
}
function issueRunAccessToken(value) {
  return Buffer.concat([Buffer.of(1), fixed323(value.nonceId, "nonceId"), u642(value.sessionExpiresAtSlot), mac(value)]).toString("base64url");
}
function verifyRunAccessToken(value) {
  if (typeof value.token !== "string") throw new TypeError("run access token required");
  const raw = Buffer.from(value.token, "base64url");
  if (raw.length !== 73 || raw.toString("base64url") !== value.token) throw new Error("run access token encoding is not canonical");
  const nonceId = raw.subarray(1, 33), sessionExpiresAtSlot = raw.readBigUInt64LE(33), actual = raw.subarray(41), signedValue = { ...value, sessionExpiresAtSlot };
  if (raw[0] !== 1 || !nonceId.equals(fixed323(value.nonceId, "nonceId")) || value.sessionExpiresAtSlot !== void 0 && sessionExpiresAtSlot !== BigInt(value.sessionExpiresAtSlot) || !timingSafeEqual(actual, mac(signedValue))) throw new Error("invalid run access token");
  if (BigInt(value.currentSlot) > sessionExpiresAtSlot) throw new Error("run session expired");
  return Object.freeze({ nonceId: Buffer.from(nonceId), sessionExpiresAtSlot });
}

// verifier/postgres-voucher-issuer.mjs
var bytes32 = (value, name) => {
  const out = Buffer.from(value);
  if (out.length !== 32) throw new TypeError(`${name} must be 32 bytes`);
  return out;
};
var positive = (value, name) => {
  const out = BigInt(value);
  if (out <= 0n) throw new RangeError(`${name} must be positive`);
  return out;
};
var same2 = (a, b) => Buffer.from(a).equals(Buffer.from(b));
var issued = (row) => Object.freeze({
  status: "issued",
  kind: row.kind,
  identity: Buffer.from(row.identity),
  voucher: Buffer.from(row.voucher),
  digest: Buffer.from(row.digest),
  signature: Buffer.from(row.signature)
});
var PostgresVoucherIssuer = class {
  constructor({
    store,
    config,
    context,
    signDigest,
    verifySignature,
    verifyWalletSignature,
    randomBytes = nodeRandomBytes2,
    replay = replayNovaGrid
  }) {
    if (!store || !config || !context)
      throw new TypeError("store, config and context required");
    for (const [n, f] of Object.entries({
      signDigest,
      verifySignature,
      verifyWalletSignature,
      randomBytes,
      replay
    }))
      if (typeof f !== "function") throw new TypeError(`${n} required`);
    Object.assign(this, {
      store,
      config: Object.freeze({ ...config }),
      context,
      signDigest,
      verifySignature,
      verifyWalletSignature,
      randomBytes,
      replay
    });
    this.challengeTtlSlots = positive(
      config.challengeTtlSlots,
      "challengeTtlSlots"
    );
    this.voucherTtlSlots = positive(config.voucherTtlSlots, "voucherTtlSlots");
    this.signingLeaseSlots = positive(
      config.signingLeaseSlots ?? 5n,
      "signingLeaseSlots"
    );
    this.authNonceTtlSlots = positive(
      config.authNonceTtlSlots ?? 10n,
      "authNonceTtlSlots"
    );
    this.runSessionTtlSlots = positive(
      config.runSessionTtlSlots,
      "runSessionTtlSlots"
    );
    this.runAccessHmacKey = bytes32(
      config.runAccessHmacKey,
      "runAccessHmacKey"
    );
  }
  async createAuthNonce({ player }) {
    const playerBytes = bytes32(player, "player"), chosenRunId = bytes32(this.randomBytes(32), "runId"), wave = 1, run = bytes32(
      await this.context.deriveRun({
        player: playerBytes,
        runId: chosenRunId
      }),
      "run"
    ), expiresAtSlot = positive(this.context.slot(), "current slot") + this.authNonceTtlSlots;
    for (let attempt = 0; attempt < 8; attempt++) {
      const nonceId = bytes32(this.randomBytes(32), "nonceId"), nonce = bytes32(this.randomBytes(32), "nonce");
      const message = createReadableAuthMessage({
        config: this.config,
        player: playerBytes,
        runId: chosenRunId,
        run,
        nonceId,
        nonce,
        wave,
        expiresAtSlot
      });
      if (await this.store.insertAuthNonce({
        nonceId,
        player: playerBytes,
        runId: chosenRunId,
        run,
        wave,
        nonce,
        message,
        expiresAtSlot
      }))
        return Object.freeze({
          nonceId,
          player: playerBytes,
          runId: chosenRunId,
          run,
          wave,
          message,
          expiresAtSlot
        });
    }
    throw new Error("unable to allocate unique auth nonce");
  }
  tokenValues(nonce, challenge) {
    const sessionExpiresAtSlot = challenge.issuedAtSlot + this.runSessionTtlSlots;
    return {
      key: this.runAccessHmacKey,
      allowedOrigin: this.config.allowedOrigin,
      program: this.config.program,
      state: this.config.state,
      configVersion: this.config.configVersion,
      rulesetHash: this.config.rulesetHash,
      buildHash: this.config.buildHash,
      nonceId: nonce.nonceId,
      player: nonce.player,
      runId: nonce.runId,
      run: nonce.run,
      initialChallengeId: challenge.challengeId,
      sessionExpiresAtSlot
    };
  }
  async authenticateChallenge({ nonceId, signature }) {
    const id = bytes32(nonceId, "nonceId"), sig = Buffer.from(signature);
    if (sig.length !== 64)
      throw new TypeError("wallet signature must be 64 bytes");
    const nonce = await this.store.getAuthNonce(id);
    if (!nonce) throw new Error("unknown auth nonce");
    const expectedMessage = createReadableAuthMessage({
      config: this.config,
      player: nonce.player,
      runId: nonce.runId,
      run: nonce.run,
      nonceId: nonce.nonceId,
      nonce: nonce.nonce,
      wave: nonce.wave,
      expiresAtSlot: nonce.expiresAtSlot
    });
    if (!same2(expectedMessage, nonce.message)) throw new Error("auth nonce origin or message mismatch");
    if (!this.verifyWalletSignature(nonce.player, nonce.message, sig))
      throw new Error("invalid wallet signature");
    let challenge;
    if (nonce.signature) {
      if (!same2(nonce.signature, sig))
        throw new Error("auth nonce already consumed");
      challenge = await this.store.getChallenge(nonce.challengeId);
    } else {
      const now = positive(this.context.slot(), "current slot"), sessionExpires = now + this.runSessionTtlSlots;
      challenge = await this.store.authenticateNonce({
        nonceId: id,
        signature: sig,
        now,
        challengeId: bytes32(this.randomBytes(32), "challengeId"),
        aiSeed: bytes32(this.randomBytes(32), "aiSeed"),
        challengeExpires: now + this.challengeTtlSlots < sessionExpires ? now + this.challengeTtlSlots : sessionExpires
      });
    }
    const values = this.tokenValues(nonce, challenge);
    return Object.freeze({
      ...challenge,
      accessToken: issueRunAccessToken(values),
      accessExpiresAtSlot: values.sessionExpiresAtSlot
    });
  }
  async authorize(accessToken) {
    const raw = Buffer.from(String(accessToken), "base64url");
    if (raw.length !== 73 || raw.toString("base64url") !== accessToken)
      throw new Error("run access token encoding is not canonical");
    const nonce = await this.store.getAuthNonce(raw.subarray(1, 33));
    if (!nonce?.signature || !nonce.challengeId)
      throw new Error("invalid run access token");
    const initial = await this.store.getChallenge(nonce.challengeId), now = positive(this.context.slot(), "current slot"), values = this.tokenValues(nonce, initial), verified = verifyRunAccessToken({ ...values, sessionExpiresAtSlot: void 0, token: accessToken, currentSlot: now });
    return {
      nonce,
      initial,
      now,
      sessionExpiresAtSlot: verified.sessionExpiresAtSlot
    };
  }
  async getAuthorizedChallenge({ accessToken, challengeId }) {
    const auth = await this.authorize(accessToken), challenge = await this.store.getChallenge(
      bytes32(challengeId, "challengeId")
    );
    if (!same2(challenge.player, auth.nonce.player) || !same2(challenge.runId, auth.nonce.runId))
      throw new Error("challenge not authorized");
    if (challenge.lifecycleVersion !== 2)
      throw Object.assign(new Error("upgrade required"), {
        code: "UPGRADE_REQUIRED"
      });
    return challenge;
  }
  async createWaveChallenge({
    accessToken,
    wave,
    previousChallengeId,
    abandon = false
  }) {
    if (!Number.isSafeInteger(wave) || wave < 1 || wave > 100)
      throw new RangeError("invalid wave");
    const auth = await this.authorize(accessToken), accessExpiresAtSlot = auth.now + this.runSessionTtlSlots, expires = auth.now + this.challengeTtlSlots < accessExpiresAtSlot ? auth.now + this.challengeTtlSlots : accessExpiresAtSlot;
    if (expires <= auth.now) throw new Error("run session expired");
    const challenge = await this.store.createWaveChallenge({
      player: auth.nonce.player,
      runId: auth.nonce.runId,
      previousChallengeId: bytes32(previousChallengeId, "previousChallengeId"),
      wave,
      abandon,
      challengeId: bytes32(this.randomBytes(32), "challengeId"),
      aiSeed: bytes32(this.randomBytes(32), "aiSeed"),
      now: auth.now,
      expiresAtSlot: expires
    });
    const values = { ...this.tokenValues(auth.nonce, auth.initial), sessionExpiresAtSlot: accessExpiresAtSlot };
    return Object.freeze({ ...challenge, accessToken: issueRunAccessToken(values), accessExpiresAtSlot });
  }
  async issue({ accessToken, challengeId, playerMoves }) {
    const id = bytes32(challengeId, "challengeId"), challenge = await this.getAuthorizedChallenge({
      accessToken,
      challengeId: id
    }), slot = positive(this.context.slot(), "current slot");
    if (!challenge.consumedOutcome && slot > challenge.expiresAtSlot)
      throw new Error("challenge expired");
    const { wave, player, runId, run, aiSeed } = challenge, result = this.replay({ wave, aiSeed, playerMoves });
    if (result.winner === "incomplete")
      throw new Error("terminal player result required");
    const transcript = transcriptHash({
      ruleset: this.config.ruleset,
      buildHash: this.config.buildHash,
      aiSeed,
      playerMoves
    }), kind = result.winner === "player" ? "claim" : result.winner === "draw" || wave === 1 ? "free_retry" : "continue";
    if (kind === "free_retry") {
      await this.store.consumeChallenge({
        challengeId: id,
        outcome: kind,
        transcriptHash: transcript,
        now: slot
      });
      return Object.freeze({ status: "free_retry", wave });
    }
    const consumption = { outcome: kind, transcriptHash: transcript };
    if (challenge.consumedOutcome) {
      const existing = await this.store.getIssuance(id);
      if (!existing) throw new Error("atomic issuance invariant failed");
      return issued(
        await issuePreparedOnce({
          store: this.store,
          prepared: existing,
          consumption,
          now: slot,
          leaseSlots: this.signingLeaseSlots,
          signDigest: this.signDigest,
          verifySignature: this.verifySignature
        })
      );
    }
    const identity = bytes32(this.randomBytes(32), "issuance identity");
    let expires = slot + this.voucherTtlSlots <= challenge.expiresAtSlot ? slot + this.voucherTtlSlots : challenge.expiresAtSlot;
    if (expires <= slot) throw new Error("insufficient voucher lifetime");
    let voucher, digest;
    if (kind === "claim") {
      const amounts = this.config.waveAmounts(wave), value = {
        program: this.config.program,
        state: this.config.state,
        player,
        verifier: this.config.verifier,
        agiMint: this.config.agiMint,
        x1xMint: this.config.x1xMint,
        runId,
        configVersion: this.config.configVersion,
        wave: BigInt(wave),
        agiBurn: amounts.agiBurn,
        x1xMintAmount: amounts.x1xMint,
        rulesetHash: this.config.rulesetHash,
        buildHash: this.config.buildHash,
        transcriptHash: transcript,
        claimId: identity,
        issuedAtSlot: slot,
        expiresAtSlot: expires
      };
      voucher = encodeClaimVoucher(value);
      digest = voucherDigest(value);
    } else {
      await this.context.refreshContinue({ player, runId, run });
      const c = this.context.getContinue({ run });
      if (!same2(c.run, run)) throw new Error("trusted Continue run mismatch");
      const contextSlot = positive(c.slot, "Continue context slot");
      if (contextSlot < slot || contextSlot > challenge.expiresAtSlot)
        throw new Error("stale Continue context");
      expires = contextSlot + this.voucherTtlSlots <= challenge.expiresAtSlot ? contextSlot + this.voucherTtlSlots : challenge.expiresAtSlot;
      const quote = continueQuote(BigInt(c.reserveIn), BigInt(c.reserveOut)), value = {
        program: this.config.program,
        state: this.config.state,
        run,
        player,
        verifier: this.config.verifier,
        agiMint: this.config.agiMint,
        wxntMint: this.config.wxntMint,
        xdexProgram: this.config.xdexProgram,
        xdexPool: this.config.xdexPool,
        runId,
        configVersion: this.config.configVersion,
        wave: BigInt(wave),
        continueIndex: BigInt(c.continueIndex),
        xntIn: CONTINUE_XNT_RAW,
        minAgiOut: quote.minAgiOut,
        agiBurn: quote.agiBurn,
        transcriptHash: transcript,
        continueId: identity,
        issuedAtSlot: contextSlot,
        expiresAtSlot: expires
      };
      voucher = encodeContinueVoucher(value);
      digest = continueVoucherDigest(value);
    }
    return issued(
      await issuePreparedOnce({
        store: this.store,
        prepared: { challengeId: id, kind, identity, voucher, digest },
        consumption,
        now: slot,
        leaseSlots: this.signingLeaseSlots,
        signDigest: this.signDigest,
        verifySignature: this.verifySignature
      })
    );
  }
};

// verifier/x1-context.mjs
import { address as address2, getAddressEncoder, getProgramDerivedAddress } from "@solana/addresses";
import { createSolanaRpc } from "@solana/rpc";
var TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
var XNT_VAULT = "FSxoLLMasBzDnqPDU7VzKXDmfp34cKJxXQsoXQEvwECf";
var AGI_VAULT = "ELG1JmpJETYxZCwFBesCrpJDukfrMmND3gKtVnsKtMgi";
var enc = getAddressEncoder();
function bytes322(value, name) {
  const b = Buffer.from(value);
  if (b.length !== 32) throw new TypeError(`${name} must be 32 bytes`);
  return b;
}
function u643(data, offset) {
  return Buffer.from(data).readBigUInt64LE(offset);
}
function accountData(account, name) {
  if (!account) throw new Error(`${name} account missing`);
  if (!Array.isArray(account.data) || account.data[1] !== "base64") throw new Error(`${name} encoding mismatch`);
  return Buffer.from(account.data[0], "base64");
}
var FinalizedX1ContextCache = class {
  constructor({
    rpcUrl = "https://rpc.mainnet.x1.xyz",
    program = "EDbb88hG7UB8FvxcPqevjEA8yxQYGzjELLfBEDnVjNFd",
    state = "5Har2Phjkr4geSchiQLcMMw7Y913srUwnfN8Ks3v41Sv",
    maxAgeSlots = 8n,
    rpc = createSolanaRpc(rpcUrl)
  } = {}) {
    this.rpc = rpc;
    this.program = address2(program);
    this.state = bytes322(enc.encode(address2(state)), "state");
    this.maxAgeSlots = BigInt(maxAgeSlots);
    this.currentSlot = null;
    this.contexts = /* @__PURE__ */ new Map();
  }
  async assertGenesis(expected) {
    const actual = await this.rpc.getGenesisHash().send();
    if (actual !== expected) throw new Error("X1 genesis mismatch");
    return actual;
  }
  async refreshSlot() {
    this.currentSlot = BigInt(await this.rpc.getSlot({ commitment: "finalized" }).send());
    return this.currentSlot;
  }
  slot() {
    if (this.currentSlot === null) throw new Error("finalized slot cache not initialized");
    return this.currentSlot;
  }
  async deriveRun({ player, runId }) {
    const playerBytes = bytes322(player, "player"), runIdBytes = bytes322(runId, "runId");
    const [run] = await getProgramDerivedAddress({
      programAddress: this.program,
      seeds: ["novagrid_run", this.state, playerBytes, runIdBytes]
    });
    return Buffer.from(enc.encode(run));
  }
  async refreshContinue({ player, runId, run }) {
    const playerBytes = bytes322(player, "player"), runIdBytes = bytes322(runId, "runId"), runBytes = bytes322(run, "run");
    const expected = await this.deriveRun({ player: playerBytes, runId: runIdBytes });
    if (!expected.equals(runBytes)) throw new Error("Continue run PDA mismatch");
    const runAddress = addressFromBytes(runBytes);
    const [continueStateAddress] = await getProgramDerivedAddress({
      programAddress: this.program,
      seeds: ["novagrid_continue_state", runBytes]
    });
    const response = await this.rpc.getMultipleAccounts(
      [runAddress, continueStateAddress, address2(XNT_VAULT), address2(AGI_VAULT)],
      { commitment: "finalized", encoding: "base64" }
    ).send();
    const slot = BigInt(response.context.slot);
    const [runAccount, continueAccount, xntAccount, agiAccount] = response.value;
    if (runAccount?.owner !== this.program) throw new Error("run owner mismatch");
    const runData = accountData(runAccount, "run");
    if (runData.length < 214) throw new Error("run data too short");
    if (!runData.subarray(8, 40).equals(this.state)) throw new Error("run state mismatch");
    if (!runData.subarray(40, 72).equals(playerBytes)) throw new Error("run player mismatch");
    if (!runData.subarray(72, 104).equals(runIdBytes)) throw new Error("run ID mismatch");
    if (runData[212] !== 1) throw new Error("run inactive");
    let continueIndex = 1n;
    if (continueAccount) {
      if (continueAccount.owner !== this.program) throw new Error("Continue state owner mismatch");
      const data = accountData(continueAccount, "Continue state");
      if (data.length < 49 || !data.subarray(8, 40).equals(runBytes)) throw new Error("Continue state layout mismatch");
      continueIndex = u643(data, 40);
      if (continueIndex < 1n) throw new Error("invalid Continue index");
    }
    for (const [account, name] of [[xntAccount, "XNT vault"], [agiAccount, "AGI vault"]]) {
      if (account?.owner !== TOKEN_PROGRAM) throw new Error(`${name} owner mismatch`);
    }
    const xntData = accountData(xntAccount, "XNT vault"), agiData = accountData(agiAccount, "AGI vault");
    if (xntData.length !== 165 || agiData.length !== 165) throw new Error("vault layout mismatch");
    const context = Object.freeze({
      run: runBytes,
      slot,
      continueIndex,
      reserveIn: u643(xntData, 64),
      reserveOut: u643(agiData, 64)
    });
    this.currentSlot = slot;
    this.contexts.set(runBytes.toString("hex"), context);
    return context;
  }
  getContinue({ run }) {
    const runBytes = bytes322(run, "run");
    const context = this.contexts.get(runBytes.toString("hex"));
    if (!context) throw new Error("finalized Continue context not refreshed");
    const now = this.slot();
    if (now < context.slot || now - context.slot > this.maxAgeSlots) throw new Error("finalized Continue context stale");
    return context;
  }
};
function addressFromBytes(bytes) {
  const alphabet2 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let value = BigInt(`0x${Buffer.from(bytes).toString("hex")}`), out = "";
  while (value) {
    const r = Number(value % 58n);
    value /= 58n;
    out = alphabet2[r] + out;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    out = "1" + out;
  }
  return address2(out);
}

// verifier/service-api.mjs
function createVerifierApi({ issuer, context }) {
  if (!issuer || !context) throw new TypeError("issuer and context required");
  return Object.freeze({
    async createAuthNonce(input2) {
      await context.refreshSlot();
      return issuer.createAuthNonce(input2);
    },
    async authenticateChallenge(input2) {
      await context.refreshSlot();
      return issuer.authenticateChallenge(input2);
    },
    async createWaveChallenge(input2) {
      await context.refreshSlot();
      return issuer.createWaveChallenge(input2);
    },
    async getChallenge({ accessToken, challengeId }) {
      await context.refreshSlot();
      return issuer.getAuthorizedChallenge({ accessToken, challengeId });
    },
    async rereadVoucher(input2) {
      return this.issue(input2);
    },
    async issue({ accessToken, challengeId, playerMoves }) {
      await issuer.getAuthorizedChallenge({ accessToken, challengeId });
      await context.refreshSlot();
      return issuer.issue({ accessToken, challengeId, playerMoves });
    }
  });
}

// verifier/wallet-auth.mjs
import { createPublicKey as createPublicKey2, verify } from "node:crypto";
var ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
function verifyWalletEd25519(player, message, signature) {
  const publicBytes = Buffer.from(player), messageBytes = Buffer.from(message), signatureBytes = Buffer.from(signature);
  if (publicBytes.length !== 32) throw new TypeError("player public key must be 32 bytes");
  if (signatureBytes.length !== 64) throw new TypeError("wallet signature must be 64 bytes");
  const key = createPublicKey2({ key: Buffer.concat([ED25519_SPKI_PREFIX, publicBytes]), format: "der", type: "spki" });
  return verify(null, messageBytes, key, signatureBytes);
}

// verifier/production-factory.mjs
var SPKI = Buffer.from("302a300506032b6570032100", "hex");
var hex = (value, length, name) => {
  const text = String(value ?? "");
  if (!new RegExp(`^[0-9a-f]{${length * 2}}$`).test(text)) throw new TypeError(`${name} invalid`);
  return Buffer.from(text, "hex");
};
var b64 = (value, length, name) => {
  const text = String(value ?? ""), out = Buffer.from(text, "base64");
  if (out.length !== length || out.toString("base64") !== text) throw new TypeError(`${name} invalid`);
  return out;
};
var base582 = (bytes) => {
  const alphabet2 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = BigInt(`0x${Buffer.from(bytes).toString("hex")}`), out = "";
  while (n) {
    out = alphabet2[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const x of bytes) {
    if (x) break;
    out = "1" + out;
  }
  return out;
};
var nonceJson = (v) => ({ nonceId: Buffer.from(v.nonceId).toString("hex"), player: Buffer.from(v.player).toString("base64"), runId: Buffer.from(v.runId).toString("hex"), run: Buffer.from(v.run).toString("base64"), wave: v.wave, message: Buffer.from(v.message).toString("base64"), expiresAtSlot: BigInt(v.expiresAtSlot).toString() });
var challengeJson = (v) => ({ ...v.accessToken ? { accessToken: v.accessToken, accessExpiresAtSlot: BigInt(v.accessExpiresAtSlot).toString() } : {}, challengeId: Buffer.from(v.challengeId).toString("hex"), player: Buffer.from(v.player).toString("base64"), runId: Buffer.from(v.runId).toString("hex"), run: Buffer.from(v.run).toString("base64"), wave: v.wave, aiSeed: Buffer.from(v.aiSeed).toString("base64"), issuedAtSlot: BigInt(v.issuedAtSlot).toString(), expiresAtSlot: BigInt(v.expiresAtSlot).toString() });
var issuanceJson = (v) => v.status === "free_retry" ? { status: "free_retry", wave: v.wave } : { status: "issued", kind: v.kind, identity: Buffer.from(v.identity).toString("hex"), voucher: Buffer.from(v.voucher).toString("base64"), digest: Buffer.from(v.digest).toString("hex"), signature: Buffer.from(v.signature).toString("base64") };
function bearer(meta) {
  const match = /^Bearer ([A-Za-z0-9_-]+)$/.exec(String(meta?.authorization ?? ""));
  if (!match) throw new Error("run access bearer required");
  return match[1];
}
function routed(api) {
  return Object.freeze({ ...api, async handle(body, meta) {
    switch (body.route) {
      case "createAuthNonce": {
        const player = b64(body.player, 32, "player");
        return nonceJson(await api.createAuthNonce({ player }));
      }
      case "authenticateChallenge":
        return challengeJson(await api.authenticateChallenge({ nonceId: hex(body.nonceId, 32, "nonceId"), signature: b64(body.signature, 64, "signature") }));
      case "createWaveChallenge":
        return challengeJson(await api.createWaveChallenge({ accessToken: bearer(meta), wave: body.wave, previousChallengeId: hex(body.previousChallengeId, 32, "previousChallengeId"), abandon: body.abandon === true }));
      case "getChallenge":
        return challengeJson(await api.getChallenge({ accessToken: bearer(meta), challengeId: hex(body.challengeId, 32, "challengeId") }));
      case "issue":
      case "rereadVoucher":
        if (!Array.isArray(body.playerMoves) || body.playerMoves.length > 42 || body.playerMoves.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) throw new TypeError("invalid player moves");
        return issuanceJson(await api[body.route === "issue" ? "issue" : "rereadVoucher"]({ accessToken: bearer(meta), challengeId: hex(body.challengeId, 32, "challengeId"), playerMoves: body.playerMoves }));
      default:
        throw new Error("unknown route");
    }
  } });
}
async function createProductionVerifierApi(config, deps = {}) {
  const createContext = deps.createContext ?? ((c) => new FinalizedX1ContextCache({ rpcUrl: c.rpcUrl, program: base582(c.program), state: base582(c.state) })), createStore = deps.createStore ?? ((c) => new PostgresIssuanceStore({ databaseUrl: c.databaseUrl })), createIssuer = deps.createIssuer ?? ((options) => new PostgresVoucherIssuer(options));
  const context = createContext(config);
  await context.assertGenesis(config.expectedGenesis);
  const store = createStore(config);
  await store.ready;
  const publicKey = createPublicKey3({ key: Buffer.concat([SPKI, Buffer.from(config.verifier ?? Buffer.alloc(32))]), format: "der", type: "spki" });
  const issuer = createIssuer({ store, context, config: { ...config, waveAmounts }, signDigest: config.signDigest, verifySignature: (digest, signature) => verify2(null, Buffer.from(digest), publicKey, Buffer.from(signature)), verifyWalletSignature: verifyWalletEd25519 });
  return routed(createVerifierApi({ issuer, context }), config);
}
var runtimePromises = /* @__PURE__ */ new Map();
function getProductionVerifierApi(config) {
  const origin = exactHttpsOrigin(config.allowedOrigin);
  const existing = runtimePromises.get(origin);
  if (existing) return existing;
  let runtimePromise;
  runtimePromise = createProductionVerifierApi(config).catch((error) => {
    if (runtimePromises.get(origin) === runtimePromise) runtimePromises.delete(origin);
    throw error;
  });
  runtimePromises.set(origin, runtimePromise);
  return runtimePromise;
}

// verifier/vercel-handler.mjs
var errorBody = (code, retryable = false) => ({ status: "error", code, retryable });
function send(res, status, body, origin) {
  const bytes = Buffer.from(JSON.stringify(body));
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("content-length", String(bytes.length));
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  if (origin) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
  }
  res.end(bytes);
}
function sendPreflight(res, origin) {
  res.statusCode = 204;
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("access-control-allow-origin", origin);
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "authorization, content-type");
  res.setHeader("access-control-max-age", "600");
  res.setHeader("vary", "Origin");
  res.end();
}
async function readLimited(req, limit) {
  const declared = req.headers?.["content-length"];
  if (declared !== void 0 && (!/^\d+$/.test(declared) || Number(declared) > limit)) throw Object.assign(new Error(), { code: "BODY_TOO_LARGE" });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error(), { code: "BODY_TOO_LARGE" });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function timeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(), { code: "TIMEOUT" })), ms);
  })]).finally(() => clearTimeout(timer));
}
function classifyRuntimeFailure(error) {
  const message = String(error?.message || "");
  if (message === "auth nonce expired") return "AUTH_NONCE_EXPIRED";
  if (message === "invalid wallet signature") return "AUTH_SIGNATURE_INVALID";
  return String(error?.code || error?.name || "UNKNOWN").toUpperCase().replace(/[^A-Z0-9_]/g, "_").slice(0, 64);
}
function selectRequestOrigin(req, allowedOrigins) {
  const raw = Array.isArray(req.rawHeaders) ? req.rawHeaders : null;
  if (raw) {
    const values = [];
    for (let index = 0; index + 1 < raw.length; index += 2) if (String(raw[index]).toLowerCase() === "origin") values.push(String(raw[index + 1]));
    if (values.length !== 1) return null;
    return allowedOrigins.includes(values[0]) ? values[0] : null;
  }
  const value = typeof req.headers?.origin === "string" ? req.headers.origin : "";
  return allowedOrigins.includes(value) ? value : null;
}
function createVercelHandler({ loadConfig = loadServerlessConfig, createApi = getProductionVerifierApi, maxBodyBytes = 16384, timeoutMs = 18e3 } = {}) {
  if (typeof createApi !== "function") throw new TypeError("createApi required");
  return async function handler(req, res) {
    let baseConfig;
    try {
      baseConfig = loadConfig();
    } catch (error) {
      console.error("NOVAGRID_CONFIG_FAIL", String(error?.code || "UNKNOWN").replace(/[^A-Z0-9_]/gi, "_").slice(0, 64));
      return send(res, 503, errorBody("service_unavailable", true));
    }
    const configuredOrigins = Array.isArray(baseConfig.allowedOrigins) ? baseConfig.allowedOrigins : [baseConfig.allowedOrigin];
    const origin = selectRequestOrigin(req, configuredOrigins);
    if (!origin) return send(res, 403, errorBody("origin_forbidden"));
    if (req.method === "OPTIONS") {
      const requestedMethod = String(req.headers?.["access-control-request-method"] ?? "").toUpperCase();
      const requestedHeaders = String(req.headers?.["access-control-request-headers"] ?? "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
      if (requestedMethod !== "POST" || requestedHeaders.some((header) => header !== "authorization" && header !== "content-type")) {
        return send(res, 403, errorBody("origin_forbidden"));
      }
      return sendPreflight(res, origin);
    }
    if (req.method !== "POST") return send(res, 405, errorBody("method_not_allowed"), origin);
    if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers?.["content-type"] ?? ""))) return send(res, 415, errorBody("unsupported_media_type"), origin);
    const config = origin === baseConfig.allowedOrigin ? baseConfig : Object.freeze({ ...baseConfig, allowedOrigin: origin });
    let bytes;
    try {
      bytes = await readLimited(req, maxBodyBytes);
    } catch (error) {
      return send(res, error.code === "BODY_TOO_LARGE" ? 413 : 503, errorBody(error.code === "BODY_TOO_LARGE" ? "body_too_large" : "service_unavailable", error.code !== "BODY_TOO_LARGE"), origin);
    }
    let body;
    try {
      body = JSON.parse(bytes.toString("utf8"));
      if (!body || Array.isArray(body) || typeof body !== "object") throw new Error();
    } catch {
      return send(res, 400, errorBody("invalid_json"), origin);
    }
    try {
      const api = await createApi(config);
      const result = await timeout(Promise.resolve(api.handle(body, { authorization: req.headers?.authorization })), timeoutMs);
      return send(res, 200, result, origin);
    } catch (error) {
      const code = classifyRuntimeFailure(error);
      console.error("NOVAGRID_RUNTIME_FAIL", code);
      return send(res, 503, errorBody(error?.code === "UPGRADE_REQUIRED" ? "upgrade_required" : error?.code === "REPLAY_CONFLICT" ? "replay_conflict" : "service_unavailable", true), origin);
    }
  };
}
var vercel_handler_default = createVercelHandler();
export {
  PostgresVoucherIssuer,
  classifyRuntimeFailure,
  createReadableAuthMessage,
  createVercelHandler,
  parseAllowedOrigins,
  vercel_handler_default as default
};
