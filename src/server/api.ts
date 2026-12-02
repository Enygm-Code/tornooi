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
import { buildStandings } from './standings'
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

interface PlayerRow {
  id: number
  name: string
  icon_key: string | null
}

interface TeamRow {
  id: number
  team_name: string
  color_hex: string
  icon_key: string
  is_dummy: number
}

interface MemberRow extends PlayerRow {
  team_id: number
}

interface GroupRow {
  id: number
  group_name: string
  sort_order: number
}

interface GroupTeamRow {
  group_id: number
  team_id: number
}

interface RoundRow {
  id: number
  round_number: number
  game_type_name_snapshot: string
  rule_kind_snapshot: string
  table_name_snapshot: string
  play_type_snapshot: 'single' | 'duo'
  table_game_setup_snapshot: 'one_player' | 'two_player' | 'four_player'
  measurement_snapshot: 'score' | 'time'
  winning_method_snapshot: 'highest' | 'lowest' | 'closest'
  target_score: number | null
  joker_eligible: number
  status: 'active' | 'cancelled'
  notes: string
}

interface RoundGroupRow {
  round_id: number
  group_id: number
  group_name: string
  status: 'not_started' | 'in_progress' | 'confirmed' | 'cancelled'
  entered_count: number
  participant_count: number
}

interface LibraryTableRow {
  id: number
  table_name: string
  is_active: number
}

interface GameTypeRow {
  id: number
  name: string
  rule_kind: string
  is_active: number
}

interface CommentRow {
  id: number
  body: string
  created_at: string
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

function emptyState() {
  return {
    tournament: null,
    players: [],
    teams: [],
    groups: [],
    rounds: [],
    tables: [],
    gameTypes: [],
    comments: [],
    standings: { allround: [], bestSingle: [], bestTeam: [] },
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

async function all<T>(
  db: D1Database,
  sql: string,
  ...bindings: unknown[]
): Promise<T[]> {
  const result = await db.prepare(sql).bind(...bindings).all<T>()
  if (!result.success) throw new Error('Database query failed')
  return result.results ?? []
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

async function readState(db: D1Database, tournament: TournamentRow) {
  const tournamentId = tournament.id
  const playerRows = await all<PlayerRow>(
    db,
    `SELECT id, name, icon_key
       FROM players
      WHERE tournament_id = ?
      ORDER BY name COLLATE NOCASE, id`,
    tournamentId,
  )
  const teamRows = await all<TeamRow>(
    db,
    `SELECT id, team_name, color_hex, icon_key, is_dummy
       FROM teams
      WHERE tournament_id = ?
      ORDER BY team_name COLLATE NOCASE, id`,
    tournamentId,
  )
  const memberRows = await all<MemberRow>(
    db,
    `SELECT tm.team_id, p.id, p.name, p.icon_key
       FROM team_members tm
       JOIN players p ON p.id = tm.player_id
      WHERE tm.tournament_id = ?
      ORDER BY tm.team_id, tm.member_slot`,
    tournamentId,
  )
  const players = playerRows.map((row) => ({
    id: row.id,
    name: row.name,
    iconKey: row.icon_key,
  }))
  const membersByTeam = new Map<number, typeof players>()
  for (const row of memberRows) {
    const members = membersByTeam.get(row.team_id) ?? []
    members.push({ id: row.id, name: row.name, iconKey: row.icon_key })
    membersByTeam.set(row.team_id, members)
  }
  const teams = teamRows.map((row) => ({
    id: row.id,
    name: row.team_name,
    colorHex: row.color_hex,
    iconKey: row.icon_key,
    isDummy: Boolean(row.is_dummy),
    members: membersByTeam.get(row.id) ?? [],
  }))
  const teamsById = new Map(teams.map((team) => [team.id, team]))

  const groupRows = await all<GroupRow>(
    db,
    `SELECT id, group_name, sort_order
       FROM tournament_groups
      WHERE tournament_id = ?
      ORDER BY sort_order, id`,
    tournamentId,
  )
  const groupTeamRows = await all<GroupTeamRow>(
    db,
    `SELECT group_id, team_id
       FROM group_teams
      WHERE tournament_id = ?
      ORDER BY group_id, sort_order, id`,
    tournamentId,
  )
  const teamsByGroup = new Map<number, typeof teams>()
  for (const row of groupTeamRows) {
    const team = teamsById.get(row.team_id)
    if (!team) continue
    const groupTeams = teamsByGroup.get(row.group_id) ?? []
    groupTeams.push(team)
    teamsByGroup.set(row.group_id, groupTeams)
  }
  const groups = groupRows.map((row) => ({
    id: row.id,
    name: row.group_name,
    sortOrder: row.sort_order,
    teams: teamsByGroup.get(row.id) ?? [],
  }))

  const roundRows = await all<RoundRow>(
    db,
    `SELECT id, round_number, game_type_name_snapshot, rule_kind_snapshot,
            table_name_snapshot, play_type_snapshot, table_game_setup_snapshot,
            measurement_snapshot, winning_method_snapshot,             target_score, joker_eligible, status, notes
       FROM rounds
      WHERE tournament_id = ?
      ORDER BY round_number, id`,
    tournamentId,
  )
  const roundGroupRows = await all<RoundGroupRow>(
    db,
    `SELECT rgs.round_id, g.id AS group_id, g.group_name, rgs.status,
            (SELECT COUNT(*) FROM results res
              WHERE res.round_id = rgs.round_id AND res.group_id = rgs.group_id) AS entered_count,
            CASE WHEN r.play_type_snapshot = 'duo' THEN
              (SELECT COUNT(*)
                 FROM group_teams gt
                 JOIN teams tm ON tm.id = gt.team_id AND tm.is_dummy = 0
                WHERE gt.group_id = rgs.group_id
                  AND (SELECT COUNT(*) FROM team_members m WHERE m.team_id = tm.id) = 2)
            ELSE
              (SELECT COUNT(DISTINCT m.player_id)
                 FROM group_teams gt
                 JOIN team_members m ON m.team_id = gt.team_id
                WHERE gt.group_id = rgs.group_id)
            END AS participant_count
       FROM round_group_status rgs
       JOIN rounds r ON r.id = rgs.round_id
       JOIN tournament_groups g ON g.id = rgs.group_id
      WHERE rgs.tournament_id = ?
      ORDER BY g.sort_order, g.id`,
    tournamentId,
  )
  const groupsByRound = new Map<number, RoundGroupRow[]>()
  for (const row of roundGroupRows) {
    const roundGroups = groupsByRound.get(row.round_id) ?? []
    roundGroups.push(row)
    groupsByRound.set(row.round_id, roundGroups)
  }
  const rounds = roundRows.map((row) => ({
    id: row.id,
    roundNumber: row.round_number,
    gameTypeName: row.game_type_name_snapshot,
    ruleKind: row.rule_kind_snapshot,
    tableName: row.table_name_snapshot,
    playType: row.play_type_snapshot,
    tableGameSetup: row.table_game_setup_snapshot,
    measurement: row.measurement_snapshot,
    winningMethod: row.winning_method_snapshot,
    targetScore: row.target_score,
    jokerEligible: Boolean(row.joker_eligible),
    status: row.status,
    notes: row.notes,
    groups: (groupsByRound.get(row.id) ?? []).map((group) => ({
      groupId: group.group_id,
      groupName: group.group_name,
      status: group.status,
      enteredCount: group.entered_count,
      participantCount: group.participant_count,
    })),
  }))

  const [tableRows, gameTypeRows, commentRows, standings] = await Promise.all([
    all<LibraryTableRow>(
      db,
      `SELECT id, table_name, is_active FROM tables_library
        ORDER BY table_name COLLATE NOCASE, id`,
    ),
    all<GameTypeRow>(
      db,
      `SELECT id, name, rule_kind, is_active FROM game_types
        ORDER BY name COLLATE NOCASE, id`,
    ),
    tournament.comments_enabled
      ? all<CommentRow>(
          db,
          `SELECT id, body, created_at FROM comments
            WHERE tournament_id = ?
            ORDER BY created_at DESC, id DESC
            LIMIT 200`,
          tournamentId,
        )
      : Promise.resolve([] as CommentRow[]),
    buildStandings(db, tournamentId),
  ])

  return {
    tournament: publicTournament(tournament),
    players,
    teams,
    groups,
    rounds,
    tables: tableRows.map((row) => ({
      id: row.id,
      name: row.table_name,
      isActive: Boolean(row.is_active),
    })),
    gameTypes: gameTypeRows.map((row) => ({
      id: row.id,
      name: row.name,
      ruleKind: row.rule_kind,
      isActive: Boolean(row.is_active),
    })),
    comments: commentRows.map((row) => ({
      id: row.id,
      body: row.body,
      createdAt: row.created_at,
    })),
    standings,
  }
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

async function stateResponse(context: ApiContext, state: unknown): Promise<Response> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    toCryptoBuffer(encoder.encode(JSON.stringify(state))),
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

async function publicDraftComments(db: D1Database, tournament: TournamentRow) {
  const rows = await all<CommentRow>(
    db,
    `SELECT id, body, created_at FROM comments
      WHERE tournament_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT 200`,
    tournament.id,
  )
  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
  }))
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
  const tournament = await getTournament(context.env.tournament)
  if (!tournament) {
    return stateResponse(context, emptyState())
  }
  if (tournament.status === 'draft' && !context.get('adminAuthenticated')) {
    const comments =
      tournament.comments_enabled === 1
        ? await publicDraftComments(context.env.tournament, tournament)
        : []
    return stateResponse(context, { ...emptyState(), comments })
  }
  return stateResponse(context, await readState(context.env.tournament, tournament))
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
  return context.json(await readState(context.env.tournament, tournament), 201)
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
