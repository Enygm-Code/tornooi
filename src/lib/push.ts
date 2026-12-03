// Web Push on the client (16.3): opt-in, re-registration and removal.
import { api } from './api'

export type PushSupport = 'ios-not-installed' | 'unsupported' | 'ok'

/** Why turning notifications on failed. */
export type PushFailureKind = 'denied' | 'dismissed' | 'register' | 'server'

export class PushFailure extends Error {
  readonly kind: PushFailureKind
  /** "Name: message" of the underlying error, when available. */
  readonly detail: string | null
  constructor(kind: PushFailureKind, cause?: unknown) {
    super(kind)
    this.kind = kind
    this.detail =
      cause instanceof Error ? `${cause.name}: ${cause.message}` : cause ? String(cause) : null
  }
}

const ENABLED_KEY = 'tz-push-on'
const SW_URL = '/sw.js'

function isIos(): boolean {
  const ua = navigator.userAgent
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function pushSupport(): PushSupport {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (isIos() && !isStandalone()) return 'ios-not-installed'
  return supported ? 'ok' : 'unsupported'
}

export function isBrave(): boolean {
  return 'brave' in navigator
}

export function permission(): NotificationPermission | 'unsupported' {
  return 'Notification' in window ? Notification.permission : 'unsupported'
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`Timed out after ${ms / 1000} s`)), ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        window.clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function subscriptionKeys(sub: PushSubscription) {
  const json = sub.toJSON()
  return {
    endpoint: sub.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
  }
}

export function pushWanted(): boolean {
  try {
    return window.localStorage.getItem(ENABLED_KEY) === '1'
  } catch {
    return false
  }
}

function setWanted(on: boolean) {
  try {
    if (on) window.localStorage.setItem(ENABLED_KEY, '1')
    else window.localStorage.removeItem(ENABLED_KEY)
  } catch {
    // ignore
  }
}

/** The current browser subscription, if any. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'ok') return null
  try {
    const reg = await navigator.serviceWorker.getRegistration(SW_URL)
    return (await reg?.pushManager.getSubscription()) ?? null
  } catch {
    return null
  }
}

let lastSynced = ''

/** Turns notifications on for this device. Throws PushFailure. */
export async function enablePush(playerId: number, lang: 'en' | 'nl'): Promise<void> {
  let result: NotificationPermission
  try {
    result = await Notification.requestPermission()
  } catch (error) {
    throw new PushFailure('register', error)
  }
  if (result === 'denied') throw new PushFailure('denied')
  if (result !== 'granted') throw new PushFailure('dismissed')

  let sub: PushSubscription
  try {
    const registration = await withTimeout(navigator.serviceWorker.register(SW_URL), 15_000)
    const ready = await withTimeout(navigator.serviceWorker.ready, 15_000)
    const reg = ready ?? registration
    const { publicKey } = await api.pushPublicKey()
    sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) }))
  } catch (error) {
    throw new PushFailure('register', error)
  }
  try {
    await api.pushSubscribe({ playerId, lang, subscription: subscriptionKeys(sub) })
  } catch (error) {
    throw new PushFailure('server', error)
  }
  lastSynced = `${playerId}:${lang}:${sub.endpoint}`
  setWanted(true)
}

/** Turns notifications off: removes the browser and the server subscription. */
export async function disablePush(): Promise<void> {
  setWanted(false)
  const sub = await currentSubscription()
  if (!sub) return
  const endpoint = sub.endpoint
  try {
    await sub.unsubscribe()
  } catch {
    // ignore
  }
  lastSynced = ''
  await api.pushUnsubscribe(endpoint)
}

/**
 * Keeps the server subscription in line with the chosen name and language.
 * playerId null ("Not me") removes the server subscription.
 */
export async function syncPush(playerId: number | null, lang: 'en' | 'nl'): Promise<void> {
  if (!pushWanted() || permission() !== 'granted') return
  const sub = await currentSubscription()
  if (!sub) return
  const key = `${playerId ?? '-'}:${lang}:${sub.endpoint}`
  if (key === lastSynced) return
  lastSynced = key
  try {
    if (playerId === null) await api.pushUnsubscribe(sub.endpoint)
    else await api.pushSubscribe({ playerId, lang, subscription: subscriptionKeys(sub) })
  } catch {
    lastSynced = ''
  }
}
