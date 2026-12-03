import { describe, expect, it } from 'vitest'
import { base64UrlDecode, base64UrlEncode, encryptPayload, vapidJwt, type VapidKeys } from './webpush'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function buf(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return copy
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', buf(ikm), 'HKDF', false, ['deriveBits'])
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: buf(salt), info: buf(info) }, key, length * 8),
  )
}

/** The user agent side of RFC 8291: decrypt one aes128gcm record. */
async function decrypt(body: Uint8Array, uaKeys: CryptoKeyPair, auth: Uint8Array): Promise<Uint8Array> {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength)
  const salt = body.slice(0, 16)
  const rs = view.getUint32(16)
  const idlen = body[20]
  const asPublic = body.slice(21, 21 + idlen)
  const ciphertext = body.slice(21 + idlen)
  expect(rs).toBe(4096)
  expect(idlen).toBe(65)
  const uaPublic = new Uint8Array((await crypto.subtle.exportKey('raw', uaKeys.publicKey)) as ArrayBuffer)
  const asKey = await crypto.subtle.importKey('raw', buf(asPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: asKey } as unknown as Parameters<SubtleCrypto['deriveBits']>[0],
      uaKeys.privateKey,
      256,
    ),
  )
  const info = new Uint8Array([...encoder.encode('WebPush: info\0'), ...uaPublic, ...asPublic])
  const ikm = await hkdf(auth, shared, info, 32)
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', buf(cek), 'AES-GCM', false, ['decrypt'])
  const record = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(nonce) }, key, buf(ciphertext)))
  // Strip padding and the last-record delimiter (0x02).
  let end = record.length - 1
  while (end >= 0 && record[end] === 0) end -= 1
  expect(record[end]).toBe(2)
  return record.slice(0, end)
}

describe('base64url', () => {
  it('round-trips bytes without padding or + / characters', () => {
    const bytes = new Uint8Array([0, 251, 255, 62, 63, 1, 2])
    const text = base64UrlEncode(bytes)
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/)
    expect([...base64UrlDecode(text)]).toEqual([...bytes])
  })

  it('decodes values with missing padding', () => {
    expect(decoder.decode(base64UrlDecode('aGk'))).toBe('hi')
  })
})

describe('encryptPayload (RFC 8291)', () => {
  it('the user agent can decrypt the message', async () => {
    const uaKeys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair
    const uaPublic = new Uint8Array((await crypto.subtle.exportKey('raw', uaKeys.publicKey)) as ArrayBuffer)
    const auth = crypto.getRandomValues(new Uint8Array(16))
    const message = JSON.stringify({ title: 'Next: Round 3', body: 'Kast is vrij 🎉', url: '/rounds/3', tag: 'next-1' })
    const body = await encryptPayload(encoder.encode(message), base64UrlEncode(uaPublic), base64UrlEncode(auth))
    expect(decoder.decode(await decrypt(body, uaKeys, auth))).toBe(message)
  })

  it('uses a fresh salt and server key per message', async () => {
    const uaKeys = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
      'deriveBits',
    ])) as CryptoKeyPair
    const uaPublic = base64UrlEncode(new Uint8Array((await crypto.subtle.exportKey('raw', uaKeys.publicKey)) as ArrayBuffer))
    const auth = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)))
    const a = await encryptPayload(encoder.encode('x'), uaPublic, auth)
    const b = await encryptPayload(encoder.encode('x'), uaPublic, auth)
    expect(base64UrlEncode(a.slice(0, 86))).not.toBe(base64UrlEncode(b.slice(0, 86)))
  })
})

describe('vapidJwt (RFC 8292)', () => {
  it('is an ES256 JWT that verifies with the public key', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair
    const raw = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer)
    const keys: VapidKeys = {
      publicKey: base64UrlEncode(raw),
      privateJwk: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey,
    }
    const jwt = await vapidJwt(keys, 'https://push.example.net', 'https://tournament.example', 1_000_000)
    const parts = jwt.split('.')
    expect(parts).toHaveLength(3)
    expect(JSON.parse(decoder.decode(base64UrlDecode(parts[0])))).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(JSON.parse(decoder.decode(base64UrlDecode(parts[1])))).toEqual({
      aud: 'https://push.example.net',
      exp: 1_000_000 + 12 * 60 * 60,
      sub: 'https://tournament.example',
    })
    const signature = base64UrlDecode(parts[2])
    expect(signature.length).toBe(64)
    const publicKey = await crypto.subtle.importKey('raw', buf(raw), { name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'verify',
    ])
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      buf(signature),
      buf(encoder.encode(`${parts[0]}.${parts[1]}`)),
    )
    expect(ok).toBe(true)
  })
})
