import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { UserAccount, UserRole } from '../../shared/types.ts';
import { AuthenticationError, AuthorizationError, NotFoundError } from '../logger.ts';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

interface PendingStateEntry {
  nonceHash: string;
  codeVerifier: string;
  expiresAt: number;
}

interface SessionRecord {
  userId: string;
  email: string;
  expiresAt: number;
}

interface ClaimedAdminRecord {
  userId: string;
  email: string;
  passwordHash: string;
}

const globalAuth = globalThis as typeof globalThis & {
  __oauthPendingStates?: Map<string, PendingStateEntry>;
  __oauthSessions?: Map<string, SessionRecord>;
  __nusantaraUsers?: Map<string, UserAccount>;
  __nusantaraPasswordHashes?: Map<string, string>;
  __nusantaraClaimedAdmin?: ClaimedAdminRecord | null;
};

const pendingStates = (globalAuth.__oauthPendingStates ??= new Map());
const sessions = (globalAuth.__oauthSessions ??= new Map());
const passwordHashes = (globalAuth.__nusantaraPasswordHashes ??= new Map());
const usersStore = (globalAuth.__nusantaraUsers ??= new Map<string, UserAccount>([
  [
    'usr-admin-seed',
    {
      id: 'usr-admin-seed',
      email: 'admin@nusantara-gis.id',
      name: 'Administrator Geospasial',
      role: 'admin',
      isActive: true,
      createdAt: '2026-11-01T08:00:00.000Z',
      lastLoginAt: '2026-12-20T09:15:00.000Z',
    },
  ],
  [
    'usr-contrib-seed',
    {
      id: 'usr-contrib-seed',
      email: 'kontributor@nusantara-gis.id',
      name: 'Tim Survei Lapangan',
      role: 'kontributor',
      isActive: true,
      createdAt: '2026-11-10T10:00:00.000Z',
      lastLoginAt: '2026-12-22T14:20:00.000Z',
    },
  ],
  [
    'usr-viewer-seed',
    {
      id: 'usr-viewer-seed',
      email: 'publik@nusantara-gis.id',
      name: 'Analis Wilayah',
      role: 'viewer',
      isActive: true,
      createdAt: '2026-11-15T11:30:00.000Z',
      lastLoginAt: '2026-12-24T16:05:00.000Z',
    },
  ],
]));

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;
  if (process.env['NODE_ENV'] === 'test' && originHeader === 'http://localhost:3000') {
    return true;
  }
  return false;
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    process.env['GOOGLE_CLIENT_ID']?.trim() && process.env['GOOGLE_CLIENT_SECRET']?.trim(),
  );
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function base64UrlSha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('base64url');
}

export function createOAuthState(): {
  state: string;
  nonce: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = base64UrlSha256(codeVerifier);

  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });

  return { state, nonce, codeChallenge };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: boolean; codeVerifier?: string } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const matches =
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
  return matches ? { valid: true, codeVerifier: entry.codeVerifier } : { valid: false };
}

export function upsertGoogleUser(profile: {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}): UserAccount {
  const normalizedEmail = profile.email.trim().toLowerCase();
  const adminEmails = (process.env['ADMIN_EMAILS'] || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  let existing: UserAccount | undefined;
  for (const user of usersStore.values()) {
    if (user.googleSub === profile.sub || user.email.toLowerCase() === normalizedEmail) {
      existing = user;
      break;
    }
  }

  const now = new Date().toISOString();
  if (existing) {
    const updated: UserAccount = {
      ...existing,
      googleSub: profile.sub,
      name: profile.name?.trim() || existing.name,
      avatarUrl: profile.picture || existing.avatarUrl,
      role: adminEmails.includes(normalizedEmail) ? 'admin' : existing.role,
      lastLoginAt: now,
    };
    usersStore.set(updated.id, updated);
    return updated;
  }

  const hasExternalAdmin = Array.from(usersStore.values()).some(
    (u) => u.googleSub && u.role === 'admin',
  );
  const assignedRole: UserRole =
    adminEmails.includes(normalizedEmail) || (!hasExternalAdmin && adminEmails.length === 0)
      ? 'admin'
      : 'kontributor';

  const newUser: UserAccount = {
    id: `usr-${crypto.randomBytes(6).toString('hex')}`,
    googleSub: profile.sub,
    email: normalizedEmail,
    name: profile.name?.trim() || normalizedEmail.split('@')[0],
    avatarUrl: profile.picture,
    role: assignedRole,
    isActive: true,
    createdAt: now,
    lastLoginAt: now,
  };
  usersStore.set(newUser.id, newUser);
  return newUser;
}

export function createSessionForUser(user: UserAccount): string {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  const sessionId = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionId, {
    userId: user.id,
    email: user.email,
    expiresAt: now + SESSION_TTL_MS,
  });
  return sessionId;
}

export function getUserFromSession(sessionId: string | undefined): UserAccount | null {
  if (!sessionId) return null;
  const session = sessions.get(sessionId);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  const user = usersStore.get(session.userId);
  if (!user || !user.isActive) return null;
  return user;
}

export function deleteSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function listUsers(): UserAccount[] {
  return Array.from(usersStore.values());
}

export function updateUserRoleAndStatus(
  userId: string,
  updates: { role?: UserRole; isActive?: boolean },
): UserAccount {
  const existing = usersStore.get(userId);
  if (!existing) {
    throw new NotFoundError('Pengguna tidak ditemukan.');
  }
  const updated: UserAccount = {
    ...existing,
    role: updates.role ?? existing.role,
    isActive: updates.isActive ?? existing.isActive,
  };
  usersStore.set(userId, updated);
  return updated;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function isFirstRunAdminSetupRequired(): boolean {
  if (process.env['ADMIN_PASSCODE']?.trim()) {
    return false;
  }
  return !globalAuth.__nusantaraClaimedAdmin;
}

export function claimFirstAdminAccount(input: {
  email: string;
  name: string;
  password: string;
}): UserAccount {
  if (!isFirstRunAdminSetupRequired()) {
    throw new AuthorizationError(
      'Akun admin pertama sudah diklaim atau ADMIN_PASSCODE telah dikonfigurasi di server.',
    );
  }
  const normalizedEmail = input.email.trim().toLowerCase();
  const now = new Date().toISOString();

  let existing: UserAccount | undefined;
  for (const user of usersStore.values()) {
    if (user.email.toLowerCase() === normalizedEmail) {
      existing = user;
      break;
    }
  }

  const adminUser: UserAccount = existing
    ? {
        ...existing,
        name: input.name.trim() || existing.name,
        role: 'admin',
        isActive: true,
        lastLoginAt: now,
      }
    : {
        id: `usr-${crypto.randomBytes(6).toString('hex')}`,
        email: normalizedEmail,
        name: input.name.trim() || normalizedEmail.split('@')[0],
        role: 'admin',
        isActive: true,
        createdAt: now,
        lastLoginAt: now,
      };

  const hashed = hashPassword(input.password);
  usersStore.set(adminUser.id, adminUser);
  passwordHashes.set(normalizedEmail, hashed);
  globalAuth.__nusantaraClaimedAdmin = {
    userId: adminUser.id,
    email: normalizedEmail,
    passwordHash: hashed,
  };
  return adminUser;
}

export function createLocalUserByAdmin(input: {
  email: string;
  name: string;
  role: UserRole;
  password: string;
}): UserAccount {
  const normalizedEmail = input.email.trim().toLowerCase();
  const now = new Date().toISOString();

  let existing: UserAccount | undefined;
  for (const user of usersStore.values()) {
    if (user.email.toLowerCase() === normalizedEmail) {
      existing = user;
      break;
    }
  }

  const user: UserAccount = existing
    ? {
        ...existing,
        name: input.name.trim() || existing.name,
        role: input.role,
        isActive: true,
      }
    : {
        id: `usr-${crypto.randomBytes(6).toString('hex')}`,
        email: normalizedEmail,
        name: input.name.trim() || normalizedEmail.split('@')[0],
        role: input.role,
        isActive: true,
        createdAt: now,
        lastLoginAt: now,
      };

  usersStore.set(user.id, user);
  passwordHashes.set(normalizedEmail, hashPassword(input.password));
  return user;
}

export function authenticateLocalUser(email: string, password: string): UserAccount {
  const normalizedEmail = email.trim().toLowerCase();
  const envPasscode = process.env['ADMIN_PASSCODE']?.trim();
  const now = new Date().toISOString();

  if (envPasscode && timingSafeTextEqual(password, envPasscode)) {
    const adminEmails = (process.env['ADMIN_EMAILS'] || '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const targetEmail = adminEmails.includes(normalizedEmail)
      ? normalizedEmail
      : normalizedEmail || adminEmails[0] || 'admin@nusantara-gis.id';

    let existing: UserAccount | undefined;
    for (const user of usersStore.values()) {
      if (user.email.toLowerCase() === targetEmail) {
        existing = user;
        break;
      }
    }
    const adminUser: UserAccount = existing
      ? { ...existing, role: 'admin', isActive: true, lastLoginAt: now }
      : {
          id: `usr-${crypto.randomBytes(6).toString('hex')}`,
          email: targetEmail,
          name: 'Administrator',
          role: 'admin',
          isActive: true,
          createdAt: now,
          lastLoginAt: now,
        };
    usersStore.set(adminUser.id, adminUser);
    return adminUser;
  }

  const storedHash = passwordHashes.get(normalizedEmail);
  if (!storedHash || !verifyPassword(password, storedHash)) {
    throw new AuthenticationError('Email atau kata sandi tidak valid.');
  }

  let matchedUser: UserAccount | undefined;
  for (const user of usersStore.values()) {
    if (user.email.toLowerCase() === normalizedEmail) {
      matchedUser = user;
      break;
    }
  }
  if (!matchedUser) {
    throw new AuthenticationError('Akun pengguna tidak ditemukan.');
  }
  if (!matchedUser.isActive) {
    throw new AuthorizationError('Akun Anda sedang dinonaktifkan oleh Administrator.');
  }

  const updated = { ...matchedUser, lastLoginAt: now };
  usersStore.set(updated.id, updated);
  return updated;
}

export function resetLocalAuthForTest(): void {
  globalAuth.__nusantaraClaimedAdmin = null;
  passwordHashes.clear();
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Autentikasi Google gagal' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Autentikasi berhasil. Jendela ini akan tertutup secara otomatis.'
    : 'Autentikasi gagal. Anda dapat menutup jendela ini dan mencoba kembali.';

  return `<!doctype html>
<html lang="id">
  <head><meta charset="utf-8" /><title>OAuth Callback</title></head>
  <body style="font-family:system-ui,sans-serif;padding:24px;color:#0f172a;background:#f8fafc;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}

export interface AuthenticatedRequest extends Request {
  authUser?: UserAccount;
}

export function attachOptionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const user = getUserFromSession(sid);
  if (user) {
    req.authUser = user;
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const user = getUserFromSession(sid);
  if (!user) {
    next(new AuthenticationError());
    return;
  }
  req.authUser = user;
  next();
}

export function requireOriginForCookieMutation(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    next(new AuthorizationError('Origin permintaan tidak diizinkan (CSRF check gagal).'));
    return;
  }
  next();
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const user = req.authUser ?? getUserFromSession(sid);
    if (!user) {
      next(new AuthenticationError());
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      next(
        new AuthorizationError(
          `Peran '${user.role}' tidak memiliki izin untuk operasi ini. Diperlukan: ${allowedRoles.join(', ')}.`,
        ),
      );
      return;
    }
    req.authUser = user;
    next();
  };
}
