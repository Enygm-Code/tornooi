import { Hono, type Context } from 'hono'
import {
  allowLoginAttempt,
  appendCookie,
  checkCredential,
  clearSessionCookie,
  isOtherPassword,
  makeDeleteToken,
  makeSessionToken,
  readSessions,
  sessionCookie,
  verifyDeleteToken,
} from './auth'
import phase2Routes from './phase2'
import gameplayRoutes from './gameplay'
import extraRoutes from './routes'
import { afterChange, runAfterResponse } from './background'
import { loadSnapshot, visibleSnapshot } from './snapshot'
import type { ApiVariables, D1Database, Env } from './types'

type AppEnv = { Bindings: Env; Variables: ApiVariables }
type ApiContext = Context<AppEnv>

const app = new Hono<AppEnv>()
const OPEN_ROUTES = new Set([
  '/api/auth/event',
  '/api/auth/admin',
  '/api/auth/logout',
  '/api/auth/admin/logout',
  '/api/me',
])
const MAX_BODY_BYTES = 16 * 1024
const encoder = new TextEncoder()

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

interface JsonBody {
  [key: string]: unknown
}

type BodyResult = { body: JsonBody } | { response: Response }

interface TournamentRow {
  id: number
  name: string
  icon_key: string
  status: 'draft' | 'published'
  joker_allocation_open: number
  max_jokers_per_player: number
  next_round_number: number
  comments_enabled: number
}

function isRecord(value: unknown): value is JsonBody {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(body: JsonBody, allowed: readonly string[]): boolean {
  return Object.keys(body).every((key) => allowed.includes(key))
}

async function readJson(context: ApiContext): Promise<BodyResult> {
  const contentType = context.req.header('content-type')?.split(';', 1)[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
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
    if (!isRecord(body)) throw new Error('Expected an object')
    return { body }
  } catch {
    return { response: context.json({ error: 'Request body must be a JSON object.' }, 400) }
  }
}

function publicTournament(row: TournamentRow) {
  return {
    id: row.id,
    name: row.name,
    iconKey: row.icon_key,
    status: row.status,
    jokerAllocationOpen: Boolean(row.joker_allocation_open),
    maxJokersPerPlayer: row.max_jokers_per_player,
    nextRoundNumber: row.next_round_number,
    commentsEnabled: Boolean(row.comments_enabled),
  }
}

async function one<T>(
  db: D1Database,
  sql: string,
  ...bindings: unknown[]
): Promise<T | null> {
  return db.prepare(sql).bind(...bindings).first<T>()
}

async function getTournament(db: D1Database): Promise<TournamentRow | null> {
  return one<TournamentRow>(
    db,
    `SELECT id, name, icon_key, status, joker_allocation_open,
            max_jokers_per_player, next_round_number, comments_enabled
       FROM tournaments
      WHERE singleton_key = 'active'
      LIMIT 1`,
  )
}

function normalizedName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/\s+/g, ' ')
  return name.length > 0 && name.length <= 120 ? name : null
}

function validIconKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 64 &&
    /^[a-z0-9_]+$/.test(value)
  )
}

async function requireAdmin(context: ApiContext): Promise<Response | null> {
  if (context.get('adminAuthenticated')) return null
  return context.json({ error: 'Admin authentication is required.' }, 403)
}

async function loginRateLimit(context: ApiContext, scope: 'event' | 'admin'): Promise<Response | null> {
  const result = await allowLoginAttempt(
    context.env.tournament,
    scope,
    context.req.header('cf-connecting-ip'),
  )
  if (result.allowed) return null
  return context.json(
    { error: 'Too many attempts. Please wait before trying again.' },
    429,
    { 'Retry-After': String(result.retryAfterSeconds) },
  )
}

function toCryptoBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return buffer
}

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function matchesIfNoneMatch(value: string | undefined, etag: string): boolean {
  if (!value) return false
  return value.split(',').some((item) => {
    const candidate = item.trim()
    return candidate === '*' || candidate.replace(/^W\//, '') === etag
  })
}

async function stateResponse(context: ApiContext, state: { serverTime: string }): Promise<Response> {
  // serverTime is left out of the ETag so unchanged data answers 304.
  const digest = await crypto.subtle.digest(
    'SHA-256',
    toCryptoBuffer(encoder.encode(JSON.stringify({ ...state, serverTime: '' }))),
  )
  const etag = `"${base64Url(new Uint8Array(digest))}"`
  context.header('ETag', etag)
  context.header('Cache-Control', 'private, no-cache')
  context.header('Vary', 'Cookie')
  if (matchesIfNoneMatch(context.req.header('if-none-match'), etag)) {
    return context.body(null, 304)
  }
  return context.json(state)
}

app.use('*', async (context, next) => {
  if (OPEN_ROUTES.has(context.req.path)) return next()
  const session = await readSessions(
    context.env.tournament,
    context.req.header('cookie'),
  )
  context.set('eventAuthenticated', session.eventAuthenticated)
  context.set('adminAuthenticated', session.adminAuthenticated)
  if (!session.eventAuthenticated) {
    return context.json({ error: 'Event authentication is required.' }, 401)
  }
  await next()
})

app.get('/api/me', async (context) => {
  const session = await readSessions(
    context.env.tournament,
    context.req.header('cookie'),
  )
  return context.json(session)
})

app.post('/api/auth/event', async (context) => {
  const limited = await loginRateLimit(context, 'event')
  if (limited) return limited
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const password = parsed.body.password
  if (typeof password !== 'string' || password.length === 0 || encoder.encode(password).length > 1024) {
    return context.json({ error: 'Enter a valid event password.' }, 400)
  }

  const matches = await checkCredential(
    context.env.tournament,
    context.env,
    'event',
    password,
  )
  const sameAsAdmin = matches
    ? await isOtherPassword(context.env.tournament, context.env, 'event', password)
    : false
  if (!matches || sameAsAdmin) {
    return context.json({ error: 'The event password is incorrect.' }, 401)
  }

  const token = await makeSessionToken(context.env.tournament, 'event')
  appendCookie(context, sessionCookie('event', token))
  const session = await readSessions(context.env.tournament, context.req.header('cookie'))
  return context.json({ eventAuthenticated: true, adminAuthenticated: session.adminAuthenticated })
})

app.post('/api/auth/admin', async (context) => {
  const eventSession = await readSessions(
    context.env.tournament,
    context.req.header('cookie'),
  )
  if (!eventSession.eventAuthenticated) {
    return context.json({ error: 'Enter the event password before the admin password.' }, 401)
  }

  const limited = await loginRateLimit(context, 'admin')
  if (limited) return limited
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const password = parsed.body.password
  if (typeof password !== 'string' || password.length === 0 || encoder.encode(password).length > 1024) {
    return context.json({ error: 'Enter a valid admin password.' }, 400)
  }

  const matches = await checkCredential(
    context.env.tournament,
    context.env,
    'admin',
    password,
  )
  if (!matches) return context.json({ error: 'The admin password is incorrect.' }, 401)

  const token = await makeSessionToken(context.env.tournament, 'admin')
  appendCookie(context, sessionCookie('admin', token))
  return context.json({ eventAuthenticated: true, adminAuthenticated: true })
})

app.post('/api/auth/logout', async (context) => {
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  appendCookie(context, clearSessionCookie('event'))
  appendCookie(context, clearSessionCookie('admin'))
  return context.json({ eventAuthenticated: false, adminAuthenticated: false })
})

app.post('/api/auth/admin/logout', async (context) => {
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  appendCookie(context, clearSessionCookie('admin'))
  const session = await readSessions(context.env.tournament, context.req.header('cookie'))
  return context.json({
    eventAuthenticated: session.eventAuthenticated,
    adminAuthenticated: false,
  })
})

app.get('/api/state', async (context) => {
  const admin = context.get('adminAuthenticated')
  const snapshot = await loadSnapshot(context.env.tournament, { admin, env: context.env })
  return stateResponse(context, visibleSnapshot(snapshot, admin))
})

app.post('/api/tournament', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!hasOnlyKeys(parsed.body, ['name', 'iconKey'])) {
    return context.json({ error: 'Only name and iconKey are accepted.' }, 400)
  }
  const name = normalizedName(parsed.body.name)
  if (!name) return context.json({ error: 'Tournament name must be 1–120 characters.' }, 400)
  const iconKey = parsed.body.iconKey === undefined ? 'pinball' : parsed.body.iconKey
  if (!validIconKey(iconKey)) {
    return context.json({ error: 'Tournament icon key is invalid.' }, 400)
  }
  if (await getTournament(context.env.tournament)) {
    return context.json({ error: 'A tournament already exists.' }, 409)
  }

  const now = new Date().toISOString()
  const settings = JSON.stringify({
    tv: {
      views: ['allround', 'best_single', 'best_team'],
      rotate: true,
      intervalSeconds: 15,
      maxEntries: 30,
      scrollMode: 'latest_confirmed',
      scrollRoundId: null,
      spotlight: true,
      individualIntervals: false,
      slideIntervals: { allround: 15, best_single: 15, best_team: 15, spotlight: 15 },
    },
    ceremony: null,
  })
  await context.env.tournament.batch([
    context.env.tournament
      .prepare(
        `INSERT INTO tournaments (singleton_key, name, icon_key, status, created_at, updated_at)
         VALUES ('active', ?, ?, 'draft', ?, ?)`,
      )
      .bind(name, iconKey, now, now),
    context.env.tournament
      .prepare(
        `INSERT INTO tournament_settings (tournament_id, settings_json, updated_at)
         SELECT id, ?, ? FROM tournaments WHERE singleton_key = 'active'`,
      )
      .bind(settings, now),
  ])
  const tournament = await getTournament(context.env.tournament)
  if (!tournament) throw new Error('Tournament creation did not produce a row')
  return context.json({ ok: true, id: tournament.id }, 201)
})

app.patch('/api/tournament', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!hasOnlyKeys(parsed.body, ['name', 'iconKey'])) {
    return context.json({ error: 'Only name and iconKey are accepted.' }, 400)
  }
  const changes: string[] = []
  const bindings: unknown[] = []
  if (Object.hasOwn(parsed.body, 'name')) {
    const name = normalizedName(parsed.body.name)
    if (!name) return context.json({ error: 'Tournament name must be 1–120 characters.' }, 400)
    changes.push('name = ?')
    bindings.push(name)
  }
  if (Object.hasOwn(parsed.body, 'iconKey')) {
    if (!validIconKey(parsed.body.iconKey)) {
      return context.json({ error: 'Tournament icon key is invalid.' }, 400)
    }
    changes.push('icon_key = ?')
    bindings.push(parsed.body.iconKey)
  }
  if (changes.length === 0) {
    return context.json({ error: 'Provide a name, an iconKey, or both.' }, 400)
  }

  const tournament = await getTournament(context.env.tournament)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  bindings.push(new Date().toISOString(), tournament.id)
  await context.env.tournament
    .prepare(
      `UPDATE tournaments SET ${changes.join(', ')}, updated_at = ?
        WHERE id = ? AND singleton_key = 'active'`,
    )
    .bind(...bindings)
    .run()
  const updated = await getTournament(context.env.tournament)
  if (!updated) throw new Error('Tournament update did not produce a row')
  return context.json({ tournament: publicTournament(updated) })
})

app.patch('/api/tournament/icon', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!hasOnlyKeys(parsed.body, ['iconKey']) || !validIconKey(parsed.body.iconKey)) {
    return context.json({ error: 'Provide a valid iconKey.' }, 400)
  }
  const tournament = await getTournament(context.env.tournament)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  await context.env.tournament
    .prepare('UPDATE tournaments SET icon_key = ?, updated_at = ? WHERE id = ?')
    .bind(parsed.body.iconKey, new Date().toISOString(), tournament.id)
    .run()
  const updated = await getTournament(context.env.tournament)
  if (!updated) throw new Error('Tournament icon update did not produce a row')
  return context.json({ tournament: publicTournament(updated) })
})

app.get('/api/tournament/jokers', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const tournament = await getTournament(context.env.tournament)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  return context.json({
    jokerAllocationOpen: Boolean(tournament.joker_allocation_open),
    maxJokersPerPlayer: tournament.max_jokers_per_player,
  })
})

app.patch('/api/tournament/jokers', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (
    !hasOnlyKeys(parsed.body, ['jokerAllocationOpen', 'maxJokersPerPlayer']) ||
    Object.keys(parsed.body).length === 0
  ) {
    return context.json(
      { error: 'Provide jokerAllocationOpen, maxJokersPerPlayer, or both.' },
      400,
    )
  }
  if (
    Object.hasOwn(parsed.body, 'jokerAllocationOpen') &&
    typeof parsed.body.jokerAllocationOpen !== 'boolean'
  ) {
    return context.json({ error: 'jokerAllocationOpen must be a boolean.' }, 400)
  }
  if (
    Object.hasOwn(parsed.body, 'maxJokersPerPlayer') &&
    (typeof parsed.body.maxJokersPerPlayer !== 'number' ||
      !Number.isSafeInteger(parsed.body.maxJokersPerPlayer) ||
      parsed.body.maxJokersPerPlayer < 0 ||
      parsed.body.maxJokersPerPlayer > 10)
  ) {
    return context.json({ error: 'maxJokersPerPlayer must be an integer from 0 to 10.' }, 400)
  }

  const tournament = await getTournament(context.env.tournament)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  if (Object.hasOwn(parsed.body, 'maxJokersPerPlayer')) {
    const highest = await one<{ highest: number | null }>(
      context.env.tournament,
      `SELECT MAX(cnt) AS highest FROM
         (SELECT COUNT(*) AS cnt FROM joker_allocations WHERE tournament_id = ? GROUP BY player_id)`,
      tournament.id,
    )
    if ((parsed.body.maxJokersPerPlayer as number) < (highest?.highest ?? 0)) {
      return context.json(
        { error: `A player already has ${highest?.highest} Jokers allocated; the maximum can't be lower.` },
        409,
      )
    }
  }
  const assignments: string[] = []
  const bindings: unknown[] = []
  if (Object.hasOwn(parsed.body, 'jokerAllocationOpen')) {
    assignments.push('joker_allocation_open = ?')
    bindings.push(Number(parsed.body.jokerAllocationOpen))
  }
  if (Object.hasOwn(parsed.body, 'maxJokersPerPlayer')) {
    assignments.push('max_jokers_per_player = ?')
    bindings.push(parsed.body.maxJokersPerPlayer)
  }
  assignments.push('updated_at = ?')
  bindings.push(new Date().toISOString(), tournament.id)
  const result = await context.env.tournament
    .prepare(`UPDATE tournaments SET ${assignments.join(', ')} WHERE id = ?`)
    .bind(...bindings)
    .run()
  if (!result.success) throw new Error('Unable to update Joker settings')
  const updated = await getTournament(context.env.tournament)
  if (!updated) throw new Error('Updated tournament could not be read')
  await runAfterResponse(context, () => afterChange(context, context.env.tournament))
  return context.json({
    jokerAllocationOpen: Boolean(updated.joker_allocation_open),
    maxJokersPerPlayer: updated.max_jokers_per_player,
  })
})

app.post('/api/tournament/publish', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!hasOnlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to publish the tournament.' }, 400)
  }
  const tournament = await getTournament(context.env.tournament)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  if (tournament.status !== 'draft') {
    return context.json({ error: 'The tournament is already published.' }, 409)
  }

  const [teamCount, groupCount, invalidTeams, unassignedTeams, invalidGroups] =
    await Promise.all([
      one<{ count: number }>(
        context.env.tournament,
        'SELECT COUNT(*) AS count FROM teams WHERE tournament_id = ?',
        tournament.id,
      ),
      one<{ count: number }>(
        context.env.tournament,
        'SELECT COUNT(*) AS count FROM tournament_groups WHERE tournament_id = ?',
        tournament.id,
      ),
      one<{ count: number }>(
        context.env.tournament,
        `SELECT COUNT(*) AS count FROM teams t
          WHERE t.tournament_id = ? AND t.is_dummy = 0
            AND (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.id) != 2`,
        tournament.id,
      ),
      one<{ count: number }>(
        context.env.tournament,
        `SELECT COUNT(*) AS count FROM teams t
          WHERE t.tournament_id = ?
            AND NOT EXISTS (SELECT 1 FROM group_teams gt WHERE gt.team_id = t.id)`,
        tournament.id,
      ),
      one<{ count: number }>(
        context.env.tournament,
        `SELECT COUNT(*) AS count FROM tournament_groups g
          WHERE g.tournament_id = ?
            AND (SELECT COUNT(*) FROM group_teams gt WHERE gt.group_id = g.id) != 2`,
        tournament.id,
      ),
    ])
  const problems: string[] = []
  if ((teamCount?.count ?? 0) === 0) problems.push('Add at least one team.')
  if ((groupCount?.count ?? 0) === 0) problems.push('Add at least one group.')
  if ((invalidTeams?.count ?? 0) > 0) problems.push('Every real team must have exactly two players.')
  if ((unassignedTeams?.count ?? 0) > 0) problems.push('Assign every team, including The Dummies, to a group.')
  if ((invalidGroups?.count ?? 0) > 0) problems.push('Every group must contain exactly two teams.')
  if (problems.length > 0) {
    return context.json({ error: 'The tournament cannot be published yet.', problems }, 409)
  }

  const now = new Date().toISOString()
  const publishedRow = await context.env.tournament
    .prepare(
      `UPDATE tournaments
          SET status = 'published', published_at = ?, joker_allocation_open = 1, updated_at = ?
        WHERE id = ? AND status = 'draft'
          AND EXISTS (SELECT 1 FROM teams WHERE tournament_id = ?)
          AND EXISTS (SELECT 1 FROM tournament_groups WHERE tournament_id = ?)
          AND NOT EXISTS (
            SELECT 1 FROM teams t
             WHERE t.tournament_id = ? AND t.is_dummy = 0
               AND (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.id) != 2
          )
          AND NOT EXISTS (
            SELECT 1 FROM teams t
             WHERE t.tournament_id = ?
               AND NOT EXISTS (SELECT 1 FROM group_teams gt WHERE gt.team_id = t.id)
          )
          AND NOT EXISTS (
            SELECT 1 FROM tournament_groups g
             WHERE g.tournament_id = ?
               AND (SELECT COUNT(*) FROM group_teams gt WHERE gt.group_id = g.id) != 2
          )
        RETURNING id`,
    )
    .bind(
      now,
      now,
      tournament.id,
      tournament.id,
      tournament.id,
      tournament.id,
      tournament.id,
      tournament.id,
    )
    .first<{ id: number }>()
  if (!publishedRow) {
    const current = await getTournament(context.env.tournament)
    if (!current) return context.json({ error: 'No tournament exists.' }, 404)
    if (current.status !== 'draft') {
      return context.json({ error: 'The tournament is already published.' }, 409)
    }
    return context.json(
      { error: 'Tournament data changed while publishing. Review the requirements and retry.' },
      409,
    )
  }
  await runAfterResponse(context, () => afterChange(context, context.env.tournament, { reevaluateQueue: true }))
  const published = await getTournament(context.env.tournament)
  if (!published) throw new Error('Tournament publish did not produce a row')
  return context.json({ tournament: publicTournament(published) })
})

app.post('/api/tournament/delete-token', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!hasOnlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to request a delete token.' }, 400)
  }
  const tournament = await getTournament(context.env.tournament)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  const deleteToken = await makeDeleteToken(
    context.env.tournament,
    tournament.id,
    tournament.name,
  )
  return context.json({ deleteToken, expiresInSeconds: 300 })
})

app.delete('/api/tournament', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (
    !hasOnlyKeys(parsed.body, ['confirm', 'name', 'deleteToken']) ||
    parsed.body.confirm !== true ||
    typeof parsed.body.name !== 'string' ||
    typeof parsed.body.deleteToken !== 'string'
  ) {
    return context.json(
      { error: 'Provide confirm: true, the exact tournament name, and the delete token.' },
      400,
    )
  }
  const tournament = await getTournament(context.env.tournament)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  if (parsed.body.name !== tournament.name) {
    return context.json({ error: 'The tournament name does not match.' }, 400)
  }
  if (
    !(await verifyDeleteToken(
      context.env.tournament,
      parsed.body.deleteToken,
      tournament.id,
      tournament.name,
    ))
  ) {
    return context.json({ error: 'The delete token is invalid or expired.' }, 400)
  }

  await context.env.tournament.batch([
    context.env.tournament
      .prepare("DELETE FROM tournaments WHERE id = ? AND singleton_key = 'active'")
      .bind(tournament.id),
  ])
  return context.json({ deleted: true })
})

app.route('/', phase2Routes)
app.route('/', extraRoutes)
app.route('/', gameplayRoutes)

app.notFound((context) => context.json({ error: 'API route not found.' }, 404))
app.onError((error, context) => {
  if (error instanceof ApiError) {
    return context.json({ error: error.message }, error.status)
  }
  console.error('API request failed', error)
  return context.json({ error: 'The request could not be completed.' }, 500)
})

export default app
