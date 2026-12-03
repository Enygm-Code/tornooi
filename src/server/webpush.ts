// Web Push with WebCrypto only: RFC 8291 (aes128gcm message encryption) and
// RFC 8292 (VAPID, ES256 JWT). The VAPID key pair lives in app_config.vapid_keys
// and is shared with the other app: never regenerate an existing pair.
import type { D1Database } from './types'

const encoder = new TextEncoder()

export interface VapidKeys {
  /** base64url uncompressed P-256 point (65 bytes). */
  publicKey: string
  privateJwk: JsonWebKey
}

export interface PushTarget {
  endpoint: string
  p256dh: string
  auth: string
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
}

export function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function buffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return copy
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function parseVapid(value: string | null | undefined): VapidKeys | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(value) as Partial<VapidKeys>
    if (typeof parsed.publicKey === 'string' && parsed.privateJwk && typeof parsed.privateJwk === 'object') {
      return { publicKey: parsed.publicKey, privateJwk: parsed.privateJwk }
    }
  } catch {
    // fall through
  }
  return null
}

/**
 * Returns the stored VAPID key pair; creates one only when it is missing
 * (INSERT OR IGNORE followed by a re-read, so a concurrent creator wins).
 */
export async function getVapidKeys(db: D1Database): Promise<VapidKeys> {
  const read = async () =>
    parseVapid(
      (await db.prepare(`SELECT config_value FROM app_config WHERE config_key = 'vapid_keys'`).first<{
        config_value: string
      }>())?.config_value,
    )
  const existing = await read()
  if (existing) return existing
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const raw = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer)
  const privateJwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey
  const value = JSON.stringify({ publicKey: base64UrlEncode(raw), privateJwk })
  await db
    .prepare(`INSERT OR IGNORE INTO app_config (config_key, config_value, updated_at) VALUES ('vapid_keys', ?, ?)`)
    .bind(value, new Date().toISOString())
    .run()
  const stored = await read()
  if (!stored) throw new Error('VAPID keys could not be stored')
  return stored
}

/** RFC 8292 VAPID JWT (ES256). WebCrypto signatures are already raw r||s. */
export async function vapidJwt(keys: VapidKeys, audience: string, subject: string, nowSeconds: number): Promise<string> {
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const payload = base64UrlEncode(
    encoder.encode(JSON.stringify({ aud: audience, exp: nowSeconds + 12 * 60 * 60, sub: subject })),
  )
  const key = await crypto.subtle.importKey(
    'jwk',
    { ...keys.privateJwk, key_ops: ['sign'] },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, buffer(encoder.encode(`${header}.${payload}`))),
  )
  return `${header}.${payload}.${base64UrlEncode(signature)}`
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', buffer(ikm), 'HKDF', false, ['deriveBits'])
  return new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: buffer(salt), info: buffer(info) },
      key,
      length * 8,
    ),
  )
}

/**
 * RFC 8291 aes128gcm encryption of one record. `salt` and `serverKeys` may be
 * passed for deterministic tests.
 */
export async function encryptPayload(
  plaintext: Uint8Array,
  p256dh: string,
  authSecret: string,
  options: { salt?: Uint8Array; serverKeys?: CryptoKeyPair } = {},
): Promise<Uint8Array> {
  const uaPublic = base64UrlDecode(p256dh)
  const auth = base64UrlDecode(authSecret)
  const serverKeys =
    options.serverKeys ??
    ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair)
  const asPublic = new Uint8Array((await crypto.subtle.exportKey('raw', serverKeys.publicKey)) as ArrayBuffer)
  const uaKey = await crypto.subtle.importKey('raw', buffer(uaPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as unknown as Parameters<SubtleCrypto['deriveBits']>[0], serverKeys.privateKey, 256),
  )
  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic)
  const ikm = await hkdf(auth, shared, keyInfo, 32)
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12)
  const aesKey = await crypto.subtle.importKey('raw', buffer(cek), 'AES-GCM', false, ['encrypt'])
  // Single record: plaintext followed by the 0x02 last-record delimiter, no padding.
  const record = concat(plaintext, new Uint8Array([2]))
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buffer(nonce) }, aesKey, buffer(record)),
  )
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, 4096)
  header[20] = asPublic.length
  header.set(asPublic, 21)
  return concat(header, ciphertext)
}

export interface PushMessage {
  title: string
  body: string
  url: string
  tag: string
}

/** Sends one push message. Returns the push service's HTTP status (0 on network failure). */
export async function sendPush(
  keys: VapidKeys,
  target: PushTarget,
  message: PushMessage,
  subject: string,
): Promise<number> {
  const audience = new URL(target.endpoint).origin
  const jwt = await vapidJwt(keys, audience, subject, Math.floor(Date.now() / 1000))
  const body = await encryptPayload(encoder.encode(JSON.stringify(message)), target.p256dh, target.auth)
  try {
    const response = await fetch(target.endpoint, {
      method: 'POST',
      headers: {
        TTL: '1800',
        Urgency: 'high',
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        Authorization: `vapid t=${jwt}, k=${keys.publicKey}`,
      },
      body: buffer(body),
    })
    return response.status
  } catch (error) {
    console.error('Push delivery failed', error)
    return 0
  }
}
