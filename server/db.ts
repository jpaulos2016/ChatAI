import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Database, SqlJsStatic } from 'sql.js';
import { PROVIDER_MAP, SERVER_CONFIG, type ProviderId } from './config.js';

const require = createRequire(import.meta.url);

// Pure JavaScript asm.js build avoids native C++ compilation and SSE4/AVX/SIGILL
// on older x86_64 CPUs such as Intel Pentium Dual E2180.
const initSqlJs = require('sql.js/dist/sql-asm-memory-growth.js') as () => Promise<SqlJsStatic>;

let dbInstance: Database | null = null;
let cachedVaultKey: Buffer | null = null;

export interface ConversationRow {
  id: string;
  title: string;
  provider: ProviderId;
  model: string;
  system_prompt: string;
  mode: 'single' | 'compare';
  compare_targets: string | null;
  created_at: number;
  updated_at: number;
  message_count?: number;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  provider: string | null;
  model: string | null;
  group_id: string | null;
  latency_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  error_code: string | null;
  created_at: number;
}

export interface StoredProviderConfig {
  provider: ProviderId;
  api_key_enc: string | null;
  base_url: string | null;
  default_model: string | null;
  updated_at: number;
}

function ensureDbDir(): void {
  const dir = path.dirname(SERVER_CONFIG.dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

export function persistDb(): void {
  if (!dbInstance) return;
  ensureDbDir();
  const data = dbInstance.export();
  const tmpPath = `${SERVER_CONFIG.dbPath}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(data), { mode: 0o600 });
  fs.renameSync(tmpPath, SERVER_CONFIG.dbPath);
}

function execSchema(db: Database): void {
  db.run(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_configs (
      provider TEXT PRIMARY KEY,
      api_key_enc TEXT,
      base_url TEXT,
      default_model TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      system_prompt TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'single',
      compare_targets TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      provider TEXT,
      model TEXT,
      group_id TEXT,
      latency_ms INTEGER,
      input_tokens INTEGER,
      output_tokens INTEGER,
      error_code TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conversation
      ON messages(conversation_id, created_at);

    CREATE INDEX IF NOT EXISTS idx_conversations_updated
      ON conversations(updated_at DESC);
  `);
}

export async function initDatabase(): Promise<Database> {
  if (dbInstance) return dbInstance;
  const SQL = await initSqlJs();
  ensureDbDir();

  if (fs.existsSync(SERVER_CONFIG.dbPath)) {
    const fileBuffer = fs.readFileSync(SERVER_CONFIG.dbPath);
    dbInstance = new SQL.Database(new Uint8Array(fileBuffer));
  } else {
    dbInstance = new SQL.Database();
  }

  dbInstance.run('PRAGMA foreign_keys = ON;');
  execSchema(dbInstance);
  pruneExpiredSessions();
  persistDb();
  return dbInstance;
}

export function getDb(): Database {
  if (!dbInstance) {
    throw new Error('Database not initialized yet.');
  }
  return dbInstance;
}

function queryAll<T>(sql: string, params: Array<string | number | null> = []): T[] {
  const db = getDb();
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

function queryOne<T>(sql: string, params: Array<string | number | null> = []): T | null {
  const rows = queryAll<T>(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function runStmt(sql: string, params: Array<string | number | null> = []): void {
  const db = getDb();
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    stmt.step();
  } finally {
    stmt.free();
  }
}

// ---------- Meta ----------
export function getMeta(key: string): string | null {
  const row = queryOne<{ value: string }>('SELECT value FROM app_meta WHERE key = ?', [key]);
  return row ? row.value : null;
}

export function setMeta(key: string, value: string): void {
  runStmt(
    'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
  persistDb();
}

// ---------- Secret Vault (AES-256-GCM for BYOK keys) ----------
function getVaultKey(): Buffer {
  if (cachedVaultKey) return cachedVaultKey;
  const envSecret = process.env.APP_MASTER_KEY || process.env.SESSION_SECRET;
  if (envSecret && envSecret.trim().length > 0) {
    cachedVaultKey = crypto.createHash('sha256').update(envSecret.trim()).digest();
    return cachedVaultKey;
  }

  const stored = getMeta('vault_key_hex');
  if (stored && /^[0-9a-f]{64}$/i.test(stored)) {
    cachedVaultKey = Buffer.from(stored, 'hex');
    return cachedVaultKey;
  }

  const fresh = crypto.randomBytes(32);
  setMeta('vault_key_hex', fresh.toString('hex'));
  cachedVaultKey = fresh;
  return cachedVaultKey;
}

export function encryptSecret(plain: string): string {
  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string | null): string | null {
  if (!payload || !payload.startsWith('v1:')) return null;
  const parts = payload.split(':');
  if (parts.length !== 4) return null;
  try {
    const key = getVaultKey();
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function maskSecret(key: string | null): string | null {
  if (!key || key.length < 4) return key ? '••••' : null;
  return `••••${key.slice(-4)}`;
}

// ---------- Sessions ----------
export function createSessionRecord(tokenHash: string, expiresAt: number): void {
  const now = Date.now();
  runStmt(
    'INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)',
    [tokenHash, now, expiresAt]
  );
  persistDb();
}

export function hasValidSession(tokenHash: string): boolean {
  const row = queryOne<{ expires_at: number }>(
    'SELECT expires_at FROM sessions WHERE token_hash = ?',
    [tokenHash]
  );
  if (!row) return false;
  if (row.expires_at < Date.now()) {
    deleteSessionRecord(tokenHash);
    return false;
  }
  return true;
}

export function deleteSessionRecord(tokenHash: string): void {
  runStmt('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
  persistDb();
}

export function deleteAllSessions(): void {
  runStmt('DELETE FROM sessions');
  persistDb();
}

export function pruneExpiredSessions(): void {
  runStmt('DELETE FROM sessions WHERE expires_at < ?', [Date.now()]);
}

// ---------- Provider Configs ----------
export function getStoredProviderConfig(provider: ProviderId): StoredProviderConfig | null {
  return queryOne<StoredProviderConfig>(
    'SELECT provider, api_key_enc, base_url, default_model, updated_at FROM provider_configs WHERE provider = ?',
    [provider]
  );
}

export function upsertProviderConfig(params: {
  provider: ProviderId;
  apiKey?: string | null;
  keepExistingKey?: boolean;
  baseUrl?: string | null;
  defaultModel?: string | null;
}): void {
  const existing = getStoredProviderConfig(params.provider);
  let apiKeyEnc: string | null = existing?.api_key_enc ?? null;
  if (!params.keepExistingKey) {
    apiKeyEnc = params.apiKey && params.apiKey.trim().length > 0 ? encryptSecret(params.apiKey.trim()) : null;
  }
  const baseUrl =
    params.baseUrl !== undefined ? (params.baseUrl?.trim() || null) : (existing?.base_url ?? null);
  const defaultModel =
    params.defaultModel !== undefined
      ? params.defaultModel?.trim() || null
      : (existing?.default_model ?? null);

  runStmt(
    `INSERT INTO provider_configs (provider, api_key_enc, base_url, default_model, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET
       api_key_enc = excluded.api_key_enc,
       base_url = excluded.base_url,
       default_model = excluded.default_model,
       updated_at = excluded.updated_at`,
    [params.provider, apiKeyEnc, baseUrl, defaultModel, Date.now()]
  );
  persistDb();
}

export function resolveProviderCredentials(provider: ProviderId): {
  apiKey: string | null;
  source: 'env' | 'saved' | 'none';
  baseUrl: string;
  defaultModel: string;
} {
  const meta = PROVIDER_MAP[provider];
  const envKey = process.env[meta.envVar]?.trim() || null;
  const stored = getStoredProviderConfig(provider);
  const savedKey = stored ? decryptSecret(stored.api_key_enc) : null;

  let apiKey: string | null = null;
  let source: 'env' | 'saved' | 'none' = 'none';

  // For Gemini, environment key takes precedence; saved keys apply to BYOK providers.
  if (envKey) {
    apiKey = envKey;
    source = 'env';
  } else if (savedKey) {
    apiKey = savedKey;
    source = 'saved';
  }

  const envBaseUrl = provider === 'custom' ? process.env.CUSTOM_OPENAI_BASE_URL?.trim() : undefined;
  const baseUrl = (stored?.base_url || envBaseUrl || meta.defaultBaseUrl).replace(/\/+$/, '');
  const envDefaultModel = provider === 'custom' ? process.env.CUSTOM_OPENAI_MODEL?.trim() : undefined;
  const defaultModel = stored?.default_model || envDefaultModel || meta.defaultModel;

  return { apiKey, source, baseUrl, defaultModel };
}

// ---------- Conversations ----------
export function listConversations(): ConversationRow[] {
  return queryAll<ConversationRow>(`
    SELECT c.*,
           (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count
    FROM conversations c
    ORDER BY c.updated_at DESC
  `);
}

export function getConversation(id: string): ConversationRow | null {
  return queryOne<ConversationRow>('SELECT * FROM conversations WHERE id = ?', [id]);
}

export function createConversation(input: {
  id: string;
  title: string;
  provider: ProviderId;
  model: string;
  systemPrompt?: string;
  mode?: 'single' | 'compare';
  compareTargets?: string | null;
}): ConversationRow {
  const now = Date.now();
  const mode = input.mode === 'compare' ? 'compare' : 'single';
  runStmt(
    `INSERT INTO conversations (id, title, provider, model, system_prompt, mode, compare_targets, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.title,
      input.provider,
      input.model,
      input.systemPrompt || '',
      mode,
      input.compareTargets || null,
      now,
      now,
    ]
  );
  persistDb();
  return getConversation(input.id)!;
}

export function updateConversation(
  id: string,
  patch: Partial<{
    title: string;
    provider: ProviderId;
    model: string;
    systemPrompt: string;
    mode: 'single' | 'compare';
    compareTargets: string | null;
  }>
): ConversationRow | null {
  const existing = getConversation(id);
  if (!existing) return null;
  const now = Date.now();
  runStmt(
    `UPDATE conversations
     SET title = ?, provider = ?, model = ?, system_prompt = ?, mode = ?, compare_targets = ?, updated_at = ?
     WHERE id = ?`,
    [
      patch.title !== undefined ? patch.title : existing.title,
      patch.provider !== undefined ? patch.provider : existing.provider,
      patch.model !== undefined ? patch.model : existing.model,
      patch.systemPrompt !== undefined ? patch.systemPrompt : existing.system_prompt,
      patch.mode !== undefined ? patch.mode : existing.mode,
      patch.compareTargets !== undefined ? patch.compareTargets : existing.compare_targets,
      now,
      id,
    ]
  );
  persistDb();
  return getConversation(id);
}

export function deleteConversation(id: string): boolean {
  const existing = getConversation(id);
  if (!existing) return false;
  runStmt('DELETE FROM messages WHERE conversation_id = ?', [id]);
  runStmt('DELETE FROM conversations WHERE id = ?', [id]);
  persistDb();
  return true;
}

// ---------- Messages ----------
export function listMessages(conversationId: string): MessageRow[] {
  return queryAll<MessageRow>(
    'SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC',
    [conversationId]
  );
}

export function addMessage(input: {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  provider?: string | null;
  model?: string | null;
  groupId?: string | null;
  latencyMs?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  errorCode?: string | null;
}): MessageRow {
  const now = Date.now();
  runStmt(
    `INSERT INTO messages (
      id, conversation_id, role, content, provider, model, group_id,
      latency_ms, input_tokens, output_tokens, error_code, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.id,
      input.conversationId,
      input.role,
      input.content,
      input.provider ?? null,
      input.model ?? null,
      input.groupId ?? null,
      input.latencyMs ?? null,
      input.inputTokens ?? null,
      input.outputTokens ?? null,
      input.errorCode ?? null,
      now,
    ]
  );
  runStmt('UPDATE conversations SET updated_at = ? WHERE id = ?', [now, input.conversationId]);
  persistDb();
  return queryOne<MessageRow>('SELECT * FROM messages WHERE id = ?', [input.id])!;
}

export function deleteMessage(conversationId: string, messageId: string): void {
  runStmt('DELETE FROM messages WHERE id = ? AND conversation_id = ?', [messageId, conversationId]);
  persistDb();
}
