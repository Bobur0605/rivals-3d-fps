import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeLevelState } from './progression.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PING_CACHE_MS = 60_000;

function resolveDataPaths() {
  const custom = String(process.env.DATA_DIR || '').trim();
  const dataDir = custom ? path.resolve(custom) : path.resolve(__dirname, 'data');
  return {
    isCustom: Boolean(custom),
    dataDir,
    accountsFile: path.join(dataDir, 'accounts.json'),
    secretFile: path.join(dataDir, '.session_secret'),
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeDbError(err) {
  if (!err) return null;
  const code = err.code ? `[${err.code}] ` : '';
  const msg = String(err.message || err)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '<redacted-uri>')
    .slice(0, 180);
  return `${code}${msg}`;
}

function buildPgPoolConfig(rawUrl) {
  let connectionString = rawUrl;
  let urlSslMode = '';
  try {
    const parsed = new URL(rawUrl);
    urlSslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    // pg@8.20+ treats ?sslmode=require in connectionString as verify-full and overrides the ssl option,
    // which breaks TLS handshakes against Supabase Supavisor pooler certificates.
    if (urlSslMode && urlSslMode !== 'verify-full') {
      parsed.searchParams.delete('sslmode');
    }
    parsed.searchParams.delete('pgbouncer');
    connectionString = parsed.toString();
  } catch {
    // Keep raw connection string as-is
  }

  const envSslMode = String(process.env.PGSSLMODE || '').toLowerCase();
  const isLocal = /localhost|127\.0\.0\.1/i.test(connectionString);
  let ssl;
  if (envSslMode === 'disable' || urlSslMode === 'disable') {
    ssl = false;
  } else if (envSslMode === 'verify-full' || urlSslMode === 'verify-full') {
    ssl = { rejectUnauthorized: true };
  } else if (isLocal) {
    ssl = false;
  } else {
    ssl = { rejectUnauthorized: false };
  }

  return { connectionString, ssl };
}

const NICKNAME_RE = /^[A-Za-z0-9_]{2,12}$/;
const PLAYER_CODE_RE = /^[0-9]{8}$/;

function generateCandidatePlayerCode() {
  return String(crypto.randomInt(10_000_000, 100_000_000));
}

export function sanitizeDisplayName(raw, fallbackPrefix = 'Ghost') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '')
    .slice(0, 12);
  if (cleaned.length >= 2) return cleaned;
  const safePrefix = String(fallbackPrefix || 'Ghost')
    .replace(/[^A-Za-z0-9_]/g, '')
    .slice(0, 7) || 'Ghost';
  const suffix = String(crypto.randomInt(1000, 9999));
  return `${safePrefix}_${suffix}`.slice(0, 12);
}

export function validateEditableName(raw) {
  const trimmed = String(raw ?? '').trim();
  if (trimmed.length < 2) {
    return { ok: false, error: "Nik kamida 2 ta belgidan iborat bo'lishi kerak" };
  }
  if (trimmed.length > 12) {
    return { ok: false, error: "Nik ko'pi bilan 12 ta belgidan iborat bo'lishi kerak" };
  }
  if (!NICKNAME_RE.test(trimmed)) {
    return {
      ok: false,
      error: "Nikda faqat harflar (A-Z), sonlar (0-9) va pastga chiziqcha (_) ishlatish mumkin",
    };
  }
  return { ok: true, name: trimmed };
}

export function sanitizeChatBody(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

function resolveSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  if (process.env.DATABASE_URL) {
    return crypto
      .createHash('sha256')
      .update(`rivals-3d-session:${process.env.DATABASE_URL}`)
      .digest('hex');
  }
  const { dataDir, secretFile } = resolveDataPaths();
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(secretFile)) {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

export function serializeAccount(record) {
  const lvl = computeLevelState(record.totalXp);
  return {
    id: record.id,
    playerCode: record.playerCode || '',
    provider: record.provider === 'google' ? 'google' : 'ghost',
    name: record.name,
    email: record.email || null,
    avatarUrl: record.avatarUrl || null,
    level: lvl.level,
    totalXp: lvl.totalXp,
    xpInLevel: lvl.xpInLevel,
    xpForNextLevel: lvl.xpForNextLevel,
    progressPct: lvl.progressPct,
    coins: Math.max(0, Math.floor(Number(record.coins) || 0)),
    stats: {
      matchesPlayed: Math.max(0, Math.floor(Number(record.matchesPlayed) || 0)),
      wins: Math.max(0, Math.floor(Number(record.wins) || 0)),
      kills: Math.max(0, Math.floor(Number(record.kills) || 0)),
      headshots: Math.max(0, Math.floor(Number(record.headshots) || 0)),
    },
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function toPublicProfile(record) {
  if (!record) return null;
  const lvl = computeLevelState(record.totalXp);
  return {
    id: record.id,
    playerCode: record.playerCode || '',
    name: record.name,
    level: lvl.level,
    provider: record.provider === 'google' ? 'google' : 'ghost',
    avatarUrl: record.avatarUrl || null,
  };
}

function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export class AccountStore {
  constructor() {
    this.mode = 'json';
    this.pool = null;
    this.accounts = new Map();
    this.googleIndex = new Map();
    this.playerCodeIndex = new Map();
    this.friendships = new Map();
    this.directMessages = [];
    this.lastBotRewardAt = new Map();
    this.paths = resolveDataPaths();
    this.sessionSecret = resolveSessionSecret();
    this.lastPingAt = 0;
    this.lastPingResult = null;
    this.dbConfigured = false;
    this.lastInitError = null;
  }

  isPersistent() {
    return this.mode === 'postgres' || this.paths.isCustom;
  }

  async init() {
    const dbUrl = String(process.env.DATABASE_URL || '').trim();
    this.dbConfigured = Boolean(dbUrl);
    this.lastInitError = null;
    const requirePostgres = /^(1|true|yes)$/i.test(String(process.env.REQUIRE_POSTGRES || '').trim());

    if (dbUrl) {
      const maxAttempts = 4;
      let lastErr = null;
      const { connectionString, ssl } = buildPgPoolConfig(dbUrl);

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        let candidatePool = null;
        try {
          const pgModule = await import('pg');
          const Pool = pgModule.Pool || pgModule.default?.Pool;
          if (!Pool) throw new Error('pg Pool export topilmadi');
          const maxConnections = Math.max(2, Math.min(20, Number(process.env.PG_POOL_MAX) || 8));
          candidatePool = new Pool({
            connectionString,
            ssl,
            max: maxConnections,
            idleTimeoutMillis: 30_000,
            connectionTimeoutMillis: 10_000,
            keepAlive: true,
            keepAliveInitialDelayMillis: 10_000,
          });
          candidatePool.on('error', (err) => {
            console.error('[RIVALS] PostgreSQL pool idle client xatosi (auto-recover):', err.message);
          });

          await candidatePool.query(`
            CREATE TABLE IF NOT EXISTS accounts (
              id TEXT PRIMARY KEY,
              player_code TEXT UNIQUE,
              provider TEXT NOT NULL DEFAULT 'ghost',
              google_sub TEXT UNIQUE,
              email TEXT,
              avatar_url TEXT,
              name TEXT NOT NULL,
              total_xp INTEGER NOT NULL DEFAULT 0,
              coins INTEGER NOT NULL DEFAULT 0,
              matches_played INTEGER NOT NULL DEFAULT 0,
              wins INTEGER NOT NULL DEFAULT 0,
              kills INTEGER NOT NULL DEFAULT 0,
              headshots INTEGER NOT NULL DEFAULT 0,
              token_version INTEGER NOT NULL DEFAULT 1,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
          `);
          await candidatePool.query('ALTER TABLE accounts ADD COLUMN IF NOT EXISTS player_code TEXT;');
          await candidatePool.query(`
            DO $$
            DECLARE
              rec RECORD;
              candidate TEXT;
            BEGIN
              FOR rec IN SELECT id FROM accounts WHERE player_code IS NULL OR player_code = '' LOOP
                LOOP
                  candidate := LPAD(FLOOR(10000000 + RANDOM() * 90000000)::BIGINT::TEXT, 8, '0');
                  EXIT WHEN NOT EXISTS (SELECT 1 FROM accounts WHERE player_code = candidate);
                END LOOP;
                UPDATE accounts SET player_code = candidate WHERE id = rec.id;
              END LOOP;
            END $$;
          `);
          await candidatePool.query('ALTER TABLE accounts ALTER COLUMN player_code SET NOT NULL;');
          await candidatePool.query(`
            DO $$
            BEGIN
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'accounts_player_code_key'
                  AND conrelid = 'accounts'::regclass
              ) THEN
                ALTER TABLE accounts ADD CONSTRAINT accounts_player_code_key UNIQUE (player_code);
              END IF;
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'accounts_player_code_format'
                  AND conrelid = 'accounts'::regclass
              ) THEN
                ALTER TABLE accounts ADD CONSTRAINT accounts_player_code_format CHECK (player_code ~ '^[0-9]{8}$');
              END IF;
            END $$;
          `);
          await candidatePool.query(
            'CREATE INDEX IF NOT EXISTS idx_accounts_updated_at ON accounts (updated_at DESC);'
          );
          await candidatePool.query(`
            DO $$
            BEGIN
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'accounts_non_negative_stats'
                  AND conrelid = 'accounts'::regclass
              ) THEN
                ALTER TABLE accounts
                  ADD CONSTRAINT accounts_non_negative_stats
                  CHECK (total_xp >= 0 AND coins >= 0 AND matches_played >= 0 AND wins >= 0 AND kills >= 0 AND headshots >= 0);
              END IF;
            END $$;
          `);
          // Enable RLS so if hosted on Supabase (public schema), anon/Data API cannot read/write accounts directly.
          await candidatePool.query('ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;');

          await candidatePool.query(`
            CREATE TABLE IF NOT EXISTS friendships (
              id TEXT PRIMARY KEY,
              requester_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
              addressee_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
              status TEXT NOT NULL DEFAULT 'pending',
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              CONSTRAINT friendships_no_self CHECK (requester_id <> addressee_id),
              CONSTRAINT friendships_valid_status CHECK (status IN ('pending', 'accepted'))
            );
          `);
          await candidatePool.query(
            'CREATE UNIQUE INDEX IF NOT EXISTS idx_friendships_pair ON friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));'
          );
          await candidatePool.query(
            'CREATE INDEX IF NOT EXISTS idx_friendships_requester ON friendships (requester_id);'
          );
          await candidatePool.query(
            'CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships (addressee_id);'
          );
          await candidatePool.query('ALTER TABLE friendships ENABLE ROW LEVEL SECURITY;');

          await candidatePool.query(`
            CREATE TABLE IF NOT EXISTS direct_messages (
              id TEXT PRIMARY KEY,
              sender_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
              recipient_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
              body TEXT NOT NULL,
              created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
              CONSTRAINT direct_messages_no_self CHECK (sender_id <> recipient_id),
              CONSTRAINT direct_messages_body_len CHECK (char_length(body) BETWEEN 1 AND 200)
            );
          `);
          await candidatePool.query(
            'CREATE INDEX IF NOT EXISTS idx_dm_pair_created ON direct_messages (LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id), created_at DESC);'
          );
          await candidatePool.query(
            'CREATE INDEX IF NOT EXISTS idx_dm_sender ON direct_messages (sender_id);'
          );
          await candidatePool.query(
            'CREATE INDEX IF NOT EXISTS idx_dm_recipient_created ON direct_messages (recipient_id, created_at DESC);'
          );
          await candidatePool.query('ALTER TABLE direct_messages ENABLE ROW LEVEL SECURITY;');

          this.pool = candidatePool;
          this.mode = 'postgres';
          this.lastPingAt = Date.now();
          this.lastPingResult = { ok: true, mode: 'postgres', persistent: true, latencyMs: 0 };
          console.log(
            `[RIVALS] Account storage: PostgreSQL (persistent, pool max=${maxConnections}, attempt ${attempt}/${maxAttempts})`
          );
          return;
        } catch (err) {
          lastErr = err;
          if (candidatePool) {
            await candidatePool.end().catch(() => {});
          }
          if (attempt < maxAttempts) {
            const delayMs = 1000 * Math.pow(2, attempt - 1);
            console.warn(
              `[RIVALS] PostgreSQL ulanish urinishi ${attempt}/${maxAttempts} muvaffaqiyatsiz (${err.message}), ${delayMs}ms dan keyin qayta uriniladi...`
            );
            await sleep(delayMs);
          }
        }
      }

      if (requirePostgres) {
        throw new Error(`PostgreSQL majburiy (REQUIRE_POSTGRES=true), lekin ulanib bo'lmadi: ${lastErr?.message}`);
      }
      this.lastInitError = sanitizeDbError(lastErr);
      console.warn(
        '[RIVALS] PostgreSQL ulanmadi, vaqtincha JSON saqlashga o‘tilmoqda:',
        this.lastInitError || 'noma’lum xato'
      );
      this.pool = null;
    } else if (requirePostgres) {
      throw new Error('REQUIRE_POSTGRES=true belgilangan, lekin DATABASE_URL kiritilmagan');
    }

    this.paths = resolveDataPaths();
    this.sessionSecret = resolveSessionSecret();
    const { dataDir, accountsFile, isCustom } = this.paths;

    let backfilledJson = false;
    fs.mkdirSync(dataDir, { recursive: true });
    if (fs.existsSync(accountsFile)) {
      try {
        const raw = fs.readFileSync(accountsFile, 'utf8');
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed.accounts) ? parsed.accounts : [];
        for (const acc of list) {
          if (acc && acc.id) {
            if (!PLAYER_CODE_RE.test(String(acc.playerCode || '')) || this.playerCodeIndex.has(acc.playerCode)) {
              let code = generateCandidatePlayerCode();
              while (this.playerCodeIndex.has(code)) {
                code = generateCandidatePlayerCode();
              }
              acc.playerCode = code;
              backfilledJson = true;
            }
            this.accounts.set(acc.id, acc);
            this.playerCodeIndex.set(acc.playerCode, acc.id);
            if (acc.googleSub) this.googleIndex.set(acc.googleSub, acc.id);
          }
        }
        const fList = Array.isArray(parsed.friendships) ? parsed.friendships : [];
        for (const f of fList) {
          if (f && f.requesterId && f.addresseeId && f.requesterId !== f.addresseeId) {
            this.friendships.set(pairKey(f.requesterId, f.addresseeId), f);
          }
        }
        const dmList = Array.isArray(parsed.directMessages) ? parsed.directMessages : [];
        this.directMessages = dmList
          .filter((m) => m && m.id && m.senderId && m.recipientId && typeof m.body === 'string')
          .slice(-5000);
      } catch (err) {
        console.warn('[RIVALS] accounts.json o‘qishda xato, yangi baza yaratiladi:', err.message);
      }
    }
    this.mode = 'json';
    if (backfilledJson) {
      this.saveJson();
    }
    console.log(`[RIVALS] Account storage: JSON (${accountsFile})`);
    if (process.env.RENDER && !isCustom) {
      console.warn(
        '[RIVALS] DIQQAT: Render free serverda DATABASE_URL sozlanmagan! Qayta deploy yoki restart bo‘lganda local accounts.json o‘chib ketishi mumkin. Doimiy saqlash uchun Supabase/Neon DATABASE_URL qo‘shing.'
      );
    }
  }

  async ping(force = false) {
    const now = Date.now();
    if (!force && this.lastPingResult && now - this.lastPingAt < DB_PING_CACHE_MS) {
      return this.lastPingResult;
    }

    if (this.mode === 'postgres' && this.pool) {
      const started = Date.now();
      try {
        await this.pool.query('SELECT 1');
        const result = {
          ok: true,
          mode: 'postgres',
          persistent: true,
          latencyMs: Date.now() - started,
        };
        this.lastPingAt = Date.now();
        this.lastPingResult = result;
        return result;
      } catch (err) {
        const result = {
          ok: false,
          mode: 'postgres',
          persistent: true,
          latencyMs: Date.now() - started,
          error: err?.message || 'DB ping failed',
        };
        this.lastPingAt = Date.now();
        this.lastPingResult = result;
        return result;
      }
    }

    const result = {
      ok: true,
      mode: 'json',
      persistent: this.paths.isCustom,
      latencyMs: 0,
    };
    this.lastPingAt = now;
    this.lastPingResult = result;
    return result;
  }

  async close() {
    if (this.mode === 'postgres' && this.pool) {
      const poolToClose = this.pool;
      this.pool = null;
      await poolToClose.end().catch((err) => {
        console.warn('[RIVALS] PostgreSQL pool yopishda xato:', err.message);
      });
      return;
    }
    try {
      this.saveJson();
    } catch (err) {
      console.warn('[RIVALS] JSON saqlashda xato (shutdown):', err.message);
    }
  }

  saveJson() {
    if (this.mode !== 'json') return;
    const { dataDir, accountsFile } = this.paths;
    fs.mkdirSync(dataDir, { recursive: true });
    const tmpFile = `${accountsFile}.tmp`;
    const payload = JSON.stringify(
      {
        accounts: Array.from(this.accounts.values()),
        friendships: Array.from(this.friendships.values()),
        directMessages: this.directMessages.slice(-5000),
      },
      null,
      2
    );
    fs.writeFileSync(tmpFile, payload, 'utf8');
    fs.renameSync(tmpFile, accountsFile);
  }

  rowToRecord(row) {
    if (!row) return null;
    return {
      id: row.id,
      playerCode: row.player_code || '',
      provider: row.provider,
      googleSub: row.google_sub,
      email: row.email,
      avatarUrl: row.avatar_url,
      name: row.name,
      totalXp: Number(row.total_xp) || 0,
      coins: Number(row.coins) || 0,
      matchesPlayed: Number(row.matches_played) || 0,
      wins: Number(row.wins) || 0,
      kills: Number(row.kills) || 0,
      headshots: Number(row.headshots) || 0,
      tokenVersion: Number(row.token_version) || 1,
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
      updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    };
  }

  async allocateUniquePlayerCode() {
    for (let i = 0; i < 30; i++) {
      const code = generateCandidatePlayerCode();
      if (this.mode === 'postgres') {
        const res = await this.pool.query('SELECT 1 FROM accounts WHERE player_code = $1 LIMIT 1', [code]);
        if (res.rowCount === 0) return code;
      } else if (!this.playerCodeIndex.has(code)) {
        return code;
      }
    }
    throw new Error('Unikal o‘yinchi ID yaratishda xatolik yuz berdi');
  }

  createSessionToken(record) {
    const payload = Buffer.from(
      JSON.stringify({ id: record.id, v: record.tokenVersion || 1 }),
      'utf8'
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(payload)
      .digest('base64url');
    return `${payload}.${sig}`;
  }

  verifySessionToken(token) {
    if (typeof token !== 'string' || !token.includes('.')) return null;
    const [payload, sig] = token.trim().split('.');
    if (!payload || !sig) return null;
    const expected = crypto
      .createHmac('sha256', this.sessionSecret)
      .update(payload)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!parsed || typeof parsed.id !== 'string') return null;
      return { id: parsed.id, version: Number(parsed.v) || 1 };
    } catch {
      return null;
    }
  }

  async getById(id) {
    if (!id) return null;
    if (this.mode === 'postgres') {
      const res = await this.pool.query('SELECT * FROM accounts WHERE id = $1', [id]);
      return this.rowToRecord(res.rows[0]);
    }
    return this.accounts.get(id) || null;
  }

  async getByGoogleSub(sub) {
    if (!sub) return null;
    if (this.mode === 'postgres') {
      const res = await this.pool.query('SELECT * FROM accounts WHERE google_sub = $1', [sub]);
      return this.rowToRecord(res.rows[0]);
    }
    const id = this.googleIndex.get(sub);
    return id ? this.accounts.get(id) || null : null;
  }

  async getByToken(token) {
    const parsed = this.verifySessionToken(token);
    if (!parsed) return null;
    const record = await this.getById(parsed.id);
    if (!record) return null;
    if ((record.tokenVersion || 1) !== parsed.version) return null;
    return record;
  }

  async createGhostAccount(rawName) {
    const trimmed = String(rawName ?? '').trim();
    let finalName;
    if (trimmed.length > 0) {
      const check = validateEditableName(trimmed);
      if (!check.ok) {
        throw Object.assign(new Error(check.error), { statusCode: 400 });
      }
      finalName = check.name;
    } else {
      finalName = sanitizeDisplayName('', 'Ghost');
    }

    const now = new Date().toISOString();
    const playerCode = await this.allocateUniquePlayerCode();
    const record = {
      id: `acc_${crypto.randomUUID().replace(/-/g, '')}`,
      playerCode,
      provider: 'ghost',
      googleSub: null,
      email: null,
      avatarUrl: null,
      name: finalName,
      totalXp: 0,
      coins: 0,
      matchesPlayed: 0,
      wins: 0,
      kills: 0,
      headshots: 0,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now,
    };

    if (this.mode === 'postgres') {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await this.pool.query(
            `INSERT INTO accounts (
              id, player_code, provider, google_sub, email, avatar_url, name,
              total_xp, coins, matches_played, wins, kills, headshots, token_version, created_at, updated_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
            [
              record.id,
              record.playerCode,
              record.provider,
              record.googleSub,
              record.email,
              record.avatarUrl,
              record.name,
              record.totalXp,
              record.coins,
              record.matchesPlayed,
              record.wins,
              record.kills,
              record.headshots,
              record.tokenVersion,
              record.createdAt,
              record.updatedAt,
            ]
          );
          break;
        } catch (err) {
          if (err?.code === '23505' && attempt < 2) {
            record.playerCode = await this.allocateUniquePlayerCode();
            continue;
          }
          throw err;
        }
      }
    } else {
      this.accounts.set(record.id, record);
      this.playerCodeIndex.set(record.playerCode, record.id);
      this.saveJson();
    }

    return {
      token: this.createSessionToken(record),
      account: serializeAccount(record),
    };
  }

  async loginOrLinkGoogle(googleUser, currentGhostAccount = null, linkOnly = false) {
    const existingGoogle = await this.getByGoogleSub(googleUser.sub);
    const now = new Date().toISOString();

    if (existingGoogle) {
      if (linkOnly && currentGhostAccount && existingGoogle.id !== currentGhostAccount.id) {
        const err = new Error(
          "Bu Google akkaunt allaqachon boshqa profilga ulangan. Kirish oynasidan to'g'ridan-to'g'ri Google bilan kiring."
        );
        err.statusCode = 409;
        throw err;
      }

      // Refresh avatar/email if changed on Google
      existingGoogle.email = googleUser.email || existingGoogle.email;
      existingGoogle.avatarUrl = googleUser.picture || existingGoogle.avatarUrl;
      existingGoogle.updatedAt = now;

      if (this.mode === 'postgres') {
        await this.pool.query(
          'UPDATE accounts SET email = $1, avatar_url = $2, updated_at = $3 WHERE id = $4',
          [existingGoogle.email, existingGoogle.avatarUrl, now, existingGoogle.id]
        );
      } else {
        this.accounts.set(existingGoogle.id, existingGoogle);
        this.saveJson();
      }

      return {
        token: this.createSessionToken(existingGoogle),
        account: serializeAccount(existingGoogle),
        upgraded: false,
      };
    }

    // Upgrade existing Ghost account in-place, preserving 100% of Level, XP, Coins & stats!
    if (currentGhostAccount && currentGhostAccount.provider === 'ghost') {
      const keepName =
        currentGhostAccount.name && !currentGhostAccount.name.startsWith('Ghost_')
          ? currentGhostAccount.name
          : sanitizeDisplayName(googleUser.name, 'Player');

      currentGhostAccount.provider = 'google';
      currentGhostAccount.googleSub = googleUser.sub;
      currentGhostAccount.email = googleUser.email;
      currentGhostAccount.avatarUrl = googleUser.picture;
      currentGhostAccount.name = keepName;
      currentGhostAccount.updatedAt = now;

      if (this.mode === 'postgres') {
        await this.pool.query(
          `UPDATE accounts
           SET provider = 'google', google_sub = $1, email = $2, avatar_url = $3, name = $4, updated_at = $5
           WHERE id = $6`,
          [
            currentGhostAccount.googleSub,
            currentGhostAccount.email,
            currentGhostAccount.avatarUrl,
            currentGhostAccount.name,
            now,
            currentGhostAccount.id,
          ]
        );
      } else {
        this.accounts.set(currentGhostAccount.id, currentGhostAccount);
        this.googleIndex.set(googleUser.sub, currentGhostAccount.id);
        this.saveJson();
      }

      return {
        token: this.createSessionToken(currentGhostAccount),
        account: serializeAccount(currentGhostAccount),
        upgraded: true,
      };
    }

    // Create brand-new Google account
    const playerCode = await this.allocateUniquePlayerCode();
    const record = {
      id: `acc_${crypto.randomUUID().replace(/-/g, '')}`,
      playerCode,
      provider: 'google',
      googleSub: googleUser.sub,
      email: googleUser.email,
      avatarUrl: googleUser.picture,
      name: sanitizeDisplayName(googleUser.name, 'Player'),
      totalXp: 0,
      coins: 0,
      matchesPlayed: 0,
      wins: 0,
      kills: 0,
      headshots: 0,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now,
    };

    if (this.mode === 'postgres') {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await this.pool.query(
            `INSERT INTO accounts (
              id, player_code, provider, google_sub, email, avatar_url, name,
              total_xp, coins, matches_played, wins, kills, headshots, token_version, created_at, updated_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
            [
              record.id,
              record.playerCode,
              record.provider,
              record.googleSub,
              record.email,
              record.avatarUrl,
              record.name,
              record.totalXp,
              record.coins,
              record.matchesPlayed,
              record.wins,
              record.kills,
              record.headshots,
              record.tokenVersion,
              record.createdAt,
              record.updatedAt,
            ]
          );
          break;
        } catch (err) {
          if (err?.code === '23505' && attempt < 2) {
            record.playerCode = await this.allocateUniquePlayerCode();
            continue;
          }
          throw err;
        }
      }
    } else {
      this.accounts.set(record.id, record);
      this.playerCodeIndex.set(record.playerCode, record.id);
      this.googleIndex.set(record.googleSub, record.id);
      this.saveJson();
    }

    return {
      token: this.createSessionToken(record),
      account: serializeAccount(record),
      upgraded: false,
    };
  }

  async updateName(id, rawName) {
    const check = validateEditableName(rawName);
    if (!check.ok) {
      const err = new Error(check.error);
      err.statusCode = 400;
      throw err;
    }

    const record = await this.getById(id);
    if (!record) {
      const err = new Error('Akkaunt topilmadi');
      err.statusCode = 404;
      throw err;
    }

    const now = new Date().toISOString();
    record.name = check.name;
    record.updatedAt = now;

    if (this.mode === 'postgres') {
      await this.pool.query('UPDATE accounts SET name = $1, updated_at = $2 WHERE id = $3', [
        record.name,
        now,
        record.id,
      ]);
    } else {
      this.accounts.set(record.id, record);
      this.saveJson();
    }

    return serializeAccount(record);
  }

  checkBotRewardRateLimit(accountId) {
    const now = Date.now();
    const last = this.lastBotRewardAt.get(accountId) || 0;
    if (now - last < 8000) {
      return false;
    }
    this.lastBotRewardAt.set(accountId, now);
    return true;
  }

  checkBotRoundRateLimit(accountId) {
    const now = Date.now();
    const key = `round:${accountId}`;
    const last = this.lastBotRewardAt.get(key) || 0;
    if (now - last < 2500) {
      return false;
    }
    this.lastBotRewardAt.set(key, now);
    return true;
  }

  async applyMatchReward(id, rewardInput) {
    const record = await this.getById(id);
    if (!record) return null;

    const before = computeLevelState(record.totalXp);
    const xpGained = Math.max(0, Math.floor(Number(rewardInput.xpGained) || 0));
    const coinsGained = Math.max(0, Math.floor(Number(rewardInput.coinsGained) || 0));
    const kills = Math.max(0, Math.floor(Number(rewardInput.kills) || 0));
    const headshots = Math.max(0, Math.floor(Number(rewardInput.headshots) || 0));
    const winInc = rewardInput.won ? 1 : 0;
    const now = new Date().toISOString();

    let updatedRecord;
    if (this.mode === 'postgres') {
      const res = await this.pool.query(
        `UPDATE accounts
         SET total_xp = total_xp + $1,
             coins = coins + $2,
             matches_played = matches_played + 1,
             wins = wins + $3,
             kills = kills + $4,
             headshots = headshots + $5,
             updated_at = $6
         WHERE id = $7
         RETURNING *`,
        [xpGained, coinsGained, winInc, kills, headshots, now, id]
      );
      updatedRecord = this.rowToRecord(res.rows[0]);
    } else {
      record.totalXp += xpGained;
      record.coins += coinsGained;
      record.matchesPlayed += 1;
      record.wins += winInc;
      record.kills += kills;
      record.headshots += headshots;
      record.updatedAt = now;
      this.accounts.set(record.id, record);
      this.saveJson();
      updatedRecord = record;
    }

    const serialized = serializeAccount(updatedRecord);
    return {
      account: serialized,
      reward: {
        source: rewardInput.source || 'bot',
        xpGained,
        coinsGained,
        kills,
        headshots,
        won: Boolean(rewardInput.won),
        oldLevel: before.level,
        newLevel: serialized.level,
        leveledUp: serialized.level > before.level,
      },
    };
  }

  async getFriendshipPair(aId, bId) {
    if (!aId || !bId || aId === bId) return null;
    if (this.mode === 'postgres') {
      const res = await this.pool.query(
        `SELECT id, requester_id, addressee_id, status, created_at, updated_at
         FROM friendships
         WHERE (requester_id = $1 AND addressee_id = $2)
            OR (requester_id = $2 AND addressee_id = $1)
         LIMIT 1`,
        [aId, bId]
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        requesterId: row.requester_id,
        addresseeId: row.addressee_id,
        status: row.status,
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
        updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
      };
    }
    return this.friendships.get(pairKey(aId, bId)) || null;
  }

  async areFriends(aId, bId) {
    const pair = await this.getFriendshipPair(aId, bId);
    return Boolean(pair && pair.status === 'accepted');
  }

  async getFriendsOverview(accountId) {
    const friends = [];
    const incoming = [];
    const outgoing = [];

    if (this.mode === 'postgres') {
      const res = await this.pool.query(
        `SELECT f.id AS friendship_id, f.requester_id, f.addressee_id, f.status, f.updated_at AS f_updated_at,
                a.id, a.player_code, a.provider, a.avatar_url, a.name, a.total_xp
         FROM friendships f
         JOIN accounts a ON a.id = CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END
         WHERE f.requester_id = $1 OR f.addressee_id = $1
         ORDER BY f.updated_at DESC`,
        [accountId]
      );
      for (const row of res.rows) {
        const profile = toPublicProfile({
          id: row.id,
          playerCode: row.player_code,
          provider: row.provider,
          avatarUrl: row.avatar_url,
          name: row.name,
          totalXp: Number(row.total_xp) || 0,
        });
        const entry = {
          ...profile,
          friendshipId: row.friendship_id,
          updatedAt:
            row.f_updated_at instanceof Date ? row.f_updated_at.toISOString() : String(row.f_updated_at),
        };
        if (row.status === 'accepted') {
          friends.push(entry);
        } else if (row.addressee_id === accountId) {
          incoming.push(entry);
        } else {
          outgoing.push(entry);
        }
      }
      return { friends, incoming, outgoing };
    }

    for (const f of this.friendships.values()) {
      if (f.requesterId !== accountId && f.addresseeId !== accountId) continue;
      const otherId = f.requesterId === accountId ? f.addresseeId : f.requesterId;
      const otherAcc = this.accounts.get(otherId);
      if (!otherAcc) continue;
      const entry = {
        ...toPublicProfile(otherAcc),
        friendshipId: f.id,
        updatedAt: f.updatedAt,
      };
      if (f.status === 'accepted') {
        friends.push(entry);
      } else if (f.addresseeId === accountId) {
        incoming.push(entry);
      } else {
        outgoing.push(entry);
      }
    }
    const byRecent = (a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    friends.sort(byRecent);
    incoming.sort(byRecent);
    outgoing.sort(byRecent);
    return { friends, incoming, outgoing };
  }

  async searchPlayers(rawQuery, currentAccountId, limit = 15) {
    const q = String(rawQuery || '').trim();
    const qNoHash = q.replace(/^#/, '').trim();
    const safeLimit = Math.max(1, Math.min(25, Number(limit) || 15));
    const overview = await this.getFriendsOverview(currentAccountId);
    const relationMap = new Map();
    for (const f of overview.friends) relationMap.set(f.id, 'friends');
    for (const f of overview.incoming) relationMap.set(f.id, 'incoming');
    for (const f of overview.outgoing) relationMap.set(f.id, 'outgoing');

    let records = [];
    if (this.mode === 'postgres') {
      if (qNoHash.length === 0) {
        const res = await this.pool.query(
          `SELECT id, player_code, provider, avatar_url, name, total_xp
           FROM accounts
           WHERE id <> $1
           ORDER BY updated_at DESC
           LIMIT $2`,
          [currentAccountId, safeLimit]
        );
        records = res.rows.map((r) => ({
          id: r.id,
          playerCode: r.player_code,
          provider: r.provider,
          avatarUrl: r.avatar_url,
          name: r.name,
          totalXp: Number(r.total_xp) || 0,
        }));
      } else {
        const escaped = qNoHash.replace(/[%_\\]/g, '\\$&');
        const res = await this.pool.query(
          `SELECT id, player_code, provider, avatar_url, name, total_xp
           FROM accounts
           WHERE id <> $1
             AND (player_code ILIKE $2 ESCAPE '\\' OR name ILIKE $2 ESCAPE '\\' OR id ILIKE $2 ESCAPE '\\')
           ORDER BY (player_code = $3) DESC, (LOWER(name) = LOWER($3)) DESC, updated_at DESC
           LIMIT $4`,
          [currentAccountId, `%${escaped}%`, qNoHash, safeLimit]
        );
        records = res.rows.map((r) => ({
          id: r.id,
          playerCode: r.player_code,
          provider: r.provider,
          avatarUrl: r.avatar_url,
          name: r.name,
          totalXp: Number(r.total_xp) || 0,
        }));
      }
    } else {
      const needle = qNoHash.toLowerCase();
      records = Array.from(this.accounts.values())
        .filter((acc) => {
          if (acc.id === currentAccountId) return false;
          if (!needle) return true;
          return (
            String(acc.playerCode || '').toLowerCase().includes(needle) ||
            String(acc.name || '').toLowerCase().includes(needle) ||
            String(acc.id || '').toLowerCase().includes(needle)
          );
        })
        .sort((a, b) => {
          if (needle) {
            const aCodeExact = String(a.playerCode || '') === qNoHash ? 1 : 0;
            const bCodeExact = String(b.playerCode || '') === qNoHash ? 1 : 0;
            if (aCodeExact !== bCodeExact) return bCodeExact - aCodeExact;
            const aExact = String(a.name || '').toLowerCase() === needle ? 1 : 0;
            const bExact = String(b.name || '').toLowerCase() === needle ? 1 : 0;
            if (aExact !== bExact) return bExact - aExact;
          }
          return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
        })
        .slice(0, safeLimit);
    }

    return records.map((rec) => ({
      ...toPublicProfile(rec),
      relation: relationMap.get(rec.id) || 'none',
    }));
  }

  async sendFriendRequest(requesterId, targetId) {
    if (!targetId || typeof targetId !== 'string') {
      throw Object.assign(new Error("O'yinchi ID topilmadi"), { statusCode: 400 });
    }
    if (requesterId === targetId) {
      throw Object.assign(new Error("O'zingizga do'stlik so'rovi yubora olmaysiz"), { statusCode: 400 });
    }
    const [requester, target] = await Promise.all([
      this.getById(requesterId),
      this.getById(targetId),
    ]);
    if (!requester || !target) {
      throw Object.assign(new Error("O'yinchi topilmadi"), { statusCode: 404 });
    }

    const existing = await this.getFriendshipPair(requesterId, targetId);
    const now = new Date().toISOString();

    if (existing) {
      if (existing.status === 'accepted') {
        return {
          status: 'accepted',
          alreadyFriends: true,
          requester: toPublicProfile(requester),
          target: toPublicProfile(target),
        };
      }
      // If the other player already sent us a request, auto-accept!
      if (existing.requesterId === targetId && existing.addresseeId === requesterId) {
        if (this.mode === 'postgres') {
          await this.pool.query(
            `UPDATE friendships SET status = 'accepted', updated_at = $1 WHERE id = $2`,
            [now, existing.id]
          );
        } else {
          existing.status = 'accepted';
          existing.updatedAt = now;
          this.friendships.set(pairKey(requesterId, targetId), existing);
          this.saveJson();
        }
        return {
          status: 'accepted',
          autoAccepted: true,
          requester: toPublicProfile(requester),
          target: toPublicProfile(target),
        };
      }
      return {
        status: 'pending',
        alreadyPending: true,
        requester: toPublicProfile(requester),
        target: toPublicProfile(target),
      };
    }

    const record = {
      id: `fr_${crypto.randomUUID().replace(/-/g, '')}`,
      requesterId,
      addresseeId: targetId,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    if (this.mode === 'postgres') {
      await this.pool.query(
        `INSERT INTO friendships (id, requester_id, addressee_id, status, created_at, updated_at)
         VALUES ($1, $2, $3, 'pending', $4, $5)`,
        [record.id, record.requesterId, record.addresseeId, record.createdAt, record.updatedAt]
      );
    } else {
      this.friendships.set(pairKey(requesterId, targetId), record);
      this.saveJson();
    }

    return {
      status: 'pending',
      requester: toPublicProfile(requester),
      target: toPublicProfile(target),
    };
  }

  async respondFriendRequest(accountId, requesterId, accept) {
    const existing = await this.getFriendshipPair(accountId, requesterId);
    if (!existing) {
      throw Object.assign(new Error("Do'stlik so'rovi topilmadi"), { statusCode: 404 });
    }

    if (accept) {
      if (existing.addresseeId !== accountId) {
        throw Object.assign(new Error("Faqat qabul qiluvchi tasdiqlay oladi"), { statusCode: 403 });
      }
      const now = new Date().toISOString();
      if (this.mode === 'postgres') {
        await this.pool.query(
          `UPDATE friendships SET status = 'accepted', updated_at = $1 WHERE id = $2`,
          [now, existing.id]
        );
      } else {
        existing.status = 'accepted';
        existing.updatedAt = now;
        this.friendships.set(pairKey(accountId, requesterId), existing);
        this.saveJson();
      }
      return { status: 'accepted', otherId: requesterId };
    }

    await this.removeFriendship(accountId, requesterId);
    return { status: 'declined', otherId: requesterId };
  }

  async removeFriendship(accountId, otherId) {
    if (!accountId || !otherId) return { removed: false };
    if (this.mode === 'postgres') {
      const res = await this.pool.query(
        `DELETE FROM friendships
         WHERE (requester_id = $1 AND addressee_id = $2)
            OR (requester_id = $2 AND addressee_id = $1)`,
        [accountId, otherId]
      );
      return { removed: (res.rowCount || 0) > 0 };
    }
    const existed = this.friendships.delete(pairKey(accountId, otherId));
    if (existed) this.saveJson();
    return { removed: existed };
  }

  async saveDirectMessage(senderId, recipientId, rawBody) {
    if (!senderId || !recipientId || senderId === recipientId) {
      throw Object.assign(new Error("Qabul qiluvchi noto'g'ri"), { statusCode: 400 });
    }
    const body = sanitizeChatBody(rawBody);
    if (!body) {
      throw Object.assign(new Error("Bo'sh xabar yuborib bo'lmaydi"), { statusCode: 400 });
    }
    const friendsOk = await this.areFriends(senderId, recipientId);
    if (!friendsOk) {
      throw Object.assign(new Error("Faqat do'stlaringizga xabar yozishingiz mumkin"), { statusCode: 403 });
    }

    const sender = await this.getById(senderId);
    const now = new Date().toISOString();
    const msg = {
      id: `dm_${crypto.randomUUID().replace(/-/g, '')}`,
      senderId,
      senderName: sender?.name || "O'yinchi",
      senderPlayerCode: sender?.playerCode || '',
      recipientId,
      body,
      createdAt: now,
    };

    if (this.mode === 'postgres') {
      await this.pool.query(
        `INSERT INTO direct_messages (id, sender_id, recipient_id, body, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [msg.id, msg.senderId, msg.recipientId, msg.body, msg.createdAt]
      );
    } else {
      this.directMessages.push({
        id: msg.id,
        senderId: msg.senderId,
        recipientId: msg.recipientId,
        body: msg.body,
        createdAt: msg.createdAt,
      });
      if (this.directMessages.length > 5000) {
        this.directMessages = this.directMessages.slice(-5000);
      }
      this.saveJson();
    }

    return msg;
  }

  async getDirectMessages(accountId, friendId, limit = 50) {
    if (!accountId || !friendId || accountId === friendId) return [];
    const friendsOk = await this.areFriends(accountId, friendId);
    if (!friendsOk) {
      throw Object.assign(new Error("Faqat do'stlaringiz bilan chat tarixini ko'rishingiz mumkin"), {
        statusCode: 403,
      });
    }
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));

    if (this.mode === 'postgres') {
      const res = await this.pool.query(
        `SELECT dm.id, dm.sender_id, dm.recipient_id, dm.body, dm.created_at,
                a.name AS sender_name, a.player_code AS sender_player_code
         FROM direct_messages dm
         JOIN accounts a ON a.id = dm.sender_id
         WHERE LEAST(dm.sender_id, dm.recipient_id) = LEAST($1, $2)
           AND GREATEST(dm.sender_id, dm.recipient_id) = GREATEST($1, $2)
         ORDER BY dm.created_at DESC
         LIMIT $3`,
        [accountId, friendId, safeLimit]
      );
      return res.rows.reverse().map((r) => ({
        id: r.id,
        senderId: r.sender_id,
        senderName: r.sender_name || "O'yinchi",
        senderPlayerCode: r.sender_player_code || '',
        recipientId: r.recipient_id,
        body: r.body,
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      }));
    }

    const pair = pairKey(accountId, friendId);
    return this.directMessages
      .filter((m) => pairKey(m.senderId, m.recipientId) === pair)
      .slice(-safeLimit)
      .map((m) => {
        const sender = this.accounts.get(m.senderId);
        return {
          id: m.id,
          senderId: m.senderId,
          senderName: sender?.name || "O'yinchi",
          senderPlayerCode: sender?.playerCode || '',
          recipientId: m.recipientId,
          body: m.body,
          createdAt: m.createdAt,
        };
      });
  }
}
