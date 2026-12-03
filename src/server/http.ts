import type { Context } from 'hono'
import type { ApiVariables, D1Database, Env } from './types'

export type AppEnv = { Bindings: Env; Variables: ApiVariables }
export type ApiContext = Context<AppEnv>
export type JsonObject = Record<string, unknown>

const MAX_BODY_BYTES = 16 * 1024
const encoder = new TextEncoder()

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function onlyKeys(body: JsonObject, keys: readonly string[]): boolean {
  return Object.keys(body).every((key) => keys.includes(key))
}

/** Every mutation takes a JSON object body. */
export async function readJson(context: ApiContext): Promise<{ body: JsonObject } | { response: Response }> {
  if (context.req.header('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    return { response: context.json({ error: 'Content-Type must be application/json.' }, 415) }
  }
  const length = Number(context.req.header('content-length') ?? 0)
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    return { response: context.json({ error: 'Request body is too large.' }, 413) }
  }
  let text: string
  try {
    text = await context.req.text()
  } catch {
    return { response: context.json({ error: 'Unable to read request body.' }, 400) }
  }
  if (encoder.encode(text).byteLength > MAX_BODY_BYTES) {
    return { response: context.json({ error: 'Request body is too large.' }, 413) }
  }
  try {
    const body: unknown = JSON.parse(text)
    if (!isObject(body)) throw new Error('Expected object')
    return { body }
  } catch {
    return { response: context.json({ error: 'Request body must be a JSON object.' }, 400) }
  }
}

export function pathId(value: string | undefined): number | null {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

export function isPositiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

export function requireAdmin(context: ApiContext): Response | null {
  return context.get('adminAuthenticated') ? null : context.json({ error: 'Admin authentication is required.' }, 403)
}

export function clientIp(context: ApiContext): string {
  return (
    context.req.header('cf-connecting-ip') ??
    context.req.header('x-forwarded-for')?.split(',')[0].trim() ??
    'unknown'
  )
}

export interface ActiveTournament {
  id: number
  name: string
  status: 'draft' | 'published'
  joker_allocation_open: number
  max_jokers_per_player: number
  comments_enabled: number
}

export async function activeTournament(db: D1Database): Promise<ActiveTournament | null> {
  return db
    .prepare(
      `SELECT id, name, status, joker_allocation_open, max_jokers_per_player, comments_enabled
         FROM tournaments WHERE singleton_key = 'active' LIMIT 1`,
    )
    .first<ActiveTournament>()
}

export function validIconKey(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64 && /^[a-z0-9_]+$/.test(value)
}
