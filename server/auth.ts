import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { SERVER_CONFIG } from './config.js';
import {
  createSessionRecord,
  deleteAllSessions,
  deleteSessionRecord,
  getMeta,
  hasValidSession,
  setMeta,
} from './db.js';

const ADMIN_HASH_KEY = 'admin_password_hash';

function getEnvAdminPassword(): string | null {
  const val = process.env.ADMIN_PASSWORD;
  return val && val.trim().length > 0 ? val.trim() : null;
}

export function getAuthStatus(): { initialized: boolean; envManaged: boolean } {
  const envPass = getEnvAdminPassword();
  if (envPass) {
    return { initialized: true, envManaged: true };
  }
  const storedHash = getMeta(ADMIN_HASH_KEY);
  return { initialized: Boolean(storedHash), envManaged: false };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, buf) => {
      if (err) reject(err);
      else resolve(buf);
    });
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

async function verifyScryptHash(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const expected = Buffer.from(expectedHex, 'hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, expected.length, (err, buf) => {
      if (err) reject(err);
      else resolve(buf);
    });
  });
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function safeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export async function verifyAdminPassword(password: string): Promise<boolean> {
  if (typeof password !== 'string' || password.length === 0) return false;
  const envPass = getEnvAdminPassword();
  if (envPass) {
    return safeCompareStrings(password, envPass);
  }
  const stored = getMeta(ADMIN_HASH_KEY);
  if (!stored) return false;
  return verifyScryptHash(password, stored);
}

export async function setupInitialPassword(password: string): Promise<void> {
  const status = getAuthStatus();
  if (status.initialized) {
    throw new Error('ALREADY_INITIALIZED');
  }
  const hashed = await hashPassword(password);
  setMeta(ADMIN_HASH_KEY, hashed);
}

export async function changeLocalPassword(currentPassword: string, newPassword: string): Promise<boolean> {
  if (getEnvAdminPassword()) {
    throw new Error('ENV_MANAGED');
  }
  const ok = await verifyAdminPassword(currentPassword);
  if (!ok) return false;
  const hashed = await hashPassword(newPassword);
  setMeta(ADMIN_HASH_KEY, hashed);
  deleteAllSessions();
  return true;
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function issueSession(): { token: string; expiresAt: number } {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = Date.now() + SERVER_CONFIG.sessionTtlMs;
  createSessionRecord(hashToken(token), expiresAt);
  return { token, expiresAt };
}

export function revokeSession(token: string): void {
  deleteSessionRecord(hashToken(token));
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export function isRequestAuthenticated(req: Request): boolean {
  const token = extractBearerToken(req);
  if (!token) return false;
  return hasValidSession(hashToken(token));
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!isRequestAuthenticated(req)) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Sessão inválida ou expirada. Faça login novamente.',
    });
    return;
  }
  next();
}

// ---------- Lightweight Sliding-Window Rate Limiter ----------
interface Bucket {
  timestamps: number[];
}

export function createRateLimiter(options: { maxRequests: number; windowMs: number; message: string }) {
  const buckets = new Map<string, Bucket>();
  let lastPrune = Date.now();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    // Periodically prune idle IP buckets to keep RAM flat on 4GB servers
    if (now - lastPrune > options.windowMs) {
      for (const [key, bucket] of buckets.entries()) {
        bucket.timestamps = bucket.timestamps.filter((t) => now - t < options.windowMs);
        if (bucket.timestamps.length === 0) buckets.delete(key);
      }
      lastPrune = now;
    }

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const bucket = buckets.get(ip) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < options.windowMs);

    if (bucket.timestamps.length >= options.maxRequests) {
      const retryAfterSec = Math.ceil((options.windowMs - (now - bucket.timestamps[0])) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: options.message,
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(ip, bucket);
    next();
  };
}
