import type { Context } from 'hono'
import type { ApiVariables, D1Database, Env, SessionPayload } from './types'

const SESSION_COOKIE: Record<SessionPayload['kind'], string> = {
  event: 'tz_event',
  admin: 'tz_admin',
}
const SESSION_SECONDS: Record<SessionPayload['kind'], number> = {
  event: 7 * 24 * 60 * 60,
  admin: 12 * 60 * 60,
}
const RATE_WINDOW_MS = 15 * 60 * 1000
const RATE_LIMIT = 10
const encoder = new TextEncoder()

function cryptoBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

interface ConfigRow {
  config_value: string
}

interface AttemptRow {
  attempt_count: number
  window_start: string
}

type Credential =
  | { kind: 'hash'; value: string }
  | { kind: 'secret'; value: string }
  | null

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function base64UrlDecode(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null
  try {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
    const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    return Uint8Array.from(binary, (char) => char.charCodeAt(0))
  } catch {
    return null
  }
}

export function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
  const maxLength = Math.max(left.length, right.length)
  let difference = left.length ^ right.length
  for (let index = 0; index < maxLength; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0)
  }
  return difference === 0
}

async function getConfig(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT config_value FROM app_config WHERE config_key = ?')
    .bind(key)
    .first<ConfigRow>()
  return row?.config_value ?? null
}

async function getVersion(db: D1Database, kind: SessionPayload['kind']): Promise<string> {
  return (await getConfig(db, `${kind}_password_version`)) ?? '0'
}

async function sessionSecret(db: D1Database): Promise<Uint8Array> {
  let value = await getConfig(db, 'session_secret')
  if (value === null) {
    const generated = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)))
    await db
      .prepare(
        'INSERT OR IGNORE INTO app_config (config_key, config_value, updated_at) VALUES (?, ?, ?)',
      )
      .bind('session_secret', generated, new Date().toISOString())
      .run()
    value = await getConfig(db, 'session_secret')
  }

  const decoded = value === null ? null : base64UrlDecode(value)
  if (!decoded || decoded.length !== 32) {
    throw new Error('Stored session signing secret is invalid')
  }
  return decoded
}

async function sign(db: D1Database, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    cryptoBuffer(await sessionSecret(db)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    cryptoBuffer(encoder.encode(message)),
  )
  return base64UrlEncode(new Uint8Array(signature))
}

async function verifySignature(
  db: D1Database,
  message: string,
  signature: string,
): Promise<boolean> {
  const supplied = base64UrlDecode(signature)
  if (!supplied) return false
  const expected = base64UrlDecode(await sign(db, message))
  return expected !== null && constantTimeEqual(expected, supplied)
}

function cookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null
  for (const item of cookieHeader.split(';')) {
    const separator = item.indexOf('=')
    if (separator < 0 || item.slice(0, separator).trim() !== name) continue
    return item.slice(separator + 1).trim()
  }
  return null
}

export async function makeSessionToken(
  db: D1Database,
  kind: SessionPayload['kind'],
): Promise<string> {
  const payload: SessionPayload = {
    kind,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS[kind],
    version: await getVersion(db, kind),
  }
  const encoded = base64UrlEncode(encoder.encode(JSON.stringify(payload)))
  const signature = await sign(db, `${kind}.${encoded}`)
  return `${encoded}.${signature}`
}

async function isValidSession(
  db: D1Database,
  cookieHeader: string | undefined,
  kind: SessionPayload['kind'],
): Promise<boolean> {
  const token = cookieValue(cookieHeader, SESSION_COOKIE[kind])
  if (!token || token.length > 2048) return false
  const [encoded, signature, extra] = token.split('.')
  if (!encoded || !signature || extra !== undefined) return false
  if (!(await verifySignature(db, `${kind}.${encoded}`, signature))) return false
  const decoded = base64UrlDecode(encoded)
  if (!decoded) return false

  try {
    const payload = JSON.parse(new TextDecoder().decode(decoded)) as Partial<SessionPayload>
    return (
      payload.kind === kind &&
      typeof payload.exp === 'number' &&
      Number.isSafeInteger(payload.exp) &&
      payload.exp > Math.floor(Date.now() / 1000) &&
      typeof payload.version === 'string' &&
      payload.version === (await getVersion(db, kind))
    )
  } catch {
    return false
  }
}

export async function readSessions(
  db: D1Database,
  cookieHeader: string | undefined,
): Promise<{ eventAuthenticated: boolean; adminAuthenticated: boolean }> {
  const eventAuthenticated = await isValidSession(db, cookieHeader, 'event')
  const adminAuthenticated =
    eventAuthenticated && (await isValidSession(db, cookieHeader, 'admin'))
  return { eventAuthenticated, adminAuthenticated }
}

export function sessionCookie(kind: SessionPayload['kind'], token: string): string {
  return `${SESSION_COOKIE[kind]}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS[kind]}`
}

export function clearSessionCookie(kind: SessionPayload['kind']): string {
  return `${SESSION_COOKIE[kind]}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0`
}

export async function makeDeleteToken(
  db: D1Database,
  tournamentId: number,
  tournamentName: string,
): Promise<string> {
  const payload = {
    purpose: 'delete-tournament',
    tournamentId,
    tournamentName,
    exp: Math.floor(Date.now() / 1000) + 5 * 60,
  }
  const encoded = base64UrlEncode(encoder.encode(JSON.stringify(payload)))
  return `${encoded}.${await sign(db, `delete.${encoded}`)}`
}

export async function verifyDeleteToken(
  db: D1Database,
  token: unknown,
  tournamentId: number,
  tournamentName: string,
): Promise<boolean> {
  if (typeof token !== 'string' || token.length > 2048) return false
  const [encoded, signature, extra] = token.split('.')
  if (!encoded || !signature || extra !== undefined) return false
  if (!(await verifySignature(db, `delete.${encoded}`, signature))) return false
  const decoded = base64UrlDecode(encoded)
  if (!decoded) return false
  try {
    const payload = JSON.parse(new TextDecoder().decode(decoded)) as {
      purpose?: unknown
      tournamentId?: unknown
      tournamentName?: unknown
      exp?: unknown
    }
    return (
      payload.purpose === 'delete-tournament' &&
      payload.tournamentId === tournamentId &&
      payload.tournamentName === tournamentName &&
      typeof payload.exp === 'number' &&
      payload.exp > Math.floor(Date.now() / 1000)
    )
  } catch {
    return false
  }
}

async function credential(
  db: D1Database,
  env: Env,
  kind: SessionPayload['kind'],
): Promise<Credential> {
  const storedHash = await getConfig(db, `${kind}_password_hash`)
  if (storedHash !== null) return { kind: 'hash', value: storedHash }
  const secret = kind === 'event' ? env.EVENT_PASSWORD : env.ADMIN_PASSWORD
  return typeof secret === 'string' && secret.length > 0
    ? { kind: 'secret', value: secret }
    : null
}

function validHash(value: string): { salt: Uint8Array; hash: Uint8Array } | null {
  const match = /^pbkdf2\$100000\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/.exec(value)
  if (!match) return null
  const salt = base64UrlDecode(match[1])
  const hash = base64UrlDecode(match[2])
  return salt?.length === 16 && hash?.length === 32 ? { salt, hash } : null
}

export async function passwordMatches(
  candidate: string,
  value: Credential,
): Promise<boolean> {
  if (!value) return false
  if (value.kind === 'secret') {
    return constantTimeEqual(encoder.encode(candidate), encoder.encode(value.value))
  }

  const stored = validHash(value.value)
  if (!stored) return false
  const key = await crypto.subtle.importKey(
    'raw',
    cryptoBuffer(encoder.encode(candidate)),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: cryptoBuffer(stored.salt),
      iterations: 100_000,
    },
    key,
    256,
  )
  return constantTimeEqual(new Uint8Array(bits), stored.hash)
}

export async function checkCredential(
  db: D1Database,
  env: Env,
  kind: SessionPayload['kind'],
  candidate: string,
): Promise<boolean> {
  return passwordMatches(candidate, await credential(db, env, kind))
}

export async function isOtherPassword(
  db: D1Database,
  env: Env,
  kind: SessionPayload['kind'],
  candidate: string,
): Promise<boolean> {
  const otherKind = kind === 'event' ? 'admin' : 'event'
  return passwordMatches(candidate, await credential(db, env, otherKind))
}

export async function allowLoginAttempt(
  db: D1Database,
  scope: SessionPayload['kind'],
  ipAddress: string | undefined,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const nowMs = Date.now()
  const now = new Date(nowMs).toISOString()
  const cutoff = new Date(nowMs - RATE_WINDOW_MS).toISOString()
  const ip = (ipAddress || 'unknown').slice(0, 128)
  const row = await db
    .prepare(
      `INSERT INTO login_attempts (client_key, attempt_count, window_start)
       VALUES (?, 1, ?)
       ON CONFLICT(client_key) DO UPDATE SET
         attempt_count = CASE WHEN login_attempts.window_start <= ? THEN 1 ELSE login_attempts.attempt_count + 1 END,
         window_start = CASE WHEN login_attempts.window_start <= ? THEN excluded.window_start ELSE login_attempts.window_start END
       RETURNING attempt_count, window_start`,
    )
    .bind(`${scope}:${ip}`, now, cutoff, cutoff)
    .first<AttemptRow>()
  if (!row) throw new Error('Unable to record login attempt')
  const allowed = row.attempt_count <= RATE_LIMIT
  const endsAt = Date.parse(row.window_start) + RATE_WINDOW_MS
  return {
    allowed,
    retryAfterSeconds: Math.max(1, Math.ceil((endsAt - nowMs) / 1000)),
  }
}

export function appendCookie(
  context: Context<{ Bindings: Env; Variables: ApiVariables }>,
  value: string,
): void {
  context.header('Set-Cookie', value, { append: true })
}

/** pbkdf2$100000$<salt>$<hash>: PBKDF2-SHA256, 16-byte salt, 32-byte output, base64url without padding. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await crypto.subtle.importKey('raw', cryptoBuffer(encoder.encode(password)), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: cryptoBuffer(salt), iterations: 100_000 },
    key,
    256,
  )
  return ['pbkdf2', '100000', base64UrlEncode(salt), base64UrlEncode(new Uint8Array(bits))].join('$')
}

/** Writes a new password hash and bumps <kind>_password_version, invalidating every session of that kind. */
export async function storePassword(db: D1Database, kind: SessionPayload['kind'], password: string): Promise<void> {
  const now = new Date().toISOString()
  const upsert = `INSERT INTO app_config (config_key, config_value, updated_at) VALUES (?, ?, ?)
                  ON CONFLICT(config_key) DO UPDATE SET config_value = excluded.config_value, updated_at = excluded.updated_at`
  await db.batch([
    db.prepare(upsert).bind(`${kind}_password_hash`, await hashPassword(password), now),
    db.prepare(upsert).bind(`${kind}_password_version`, String(Date.now()), now),
  ])
}
