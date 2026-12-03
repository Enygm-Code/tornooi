import { Hono, type Context } from 'hono'
import type { ApiVariables, D1Database, Env } from './types'
import { afterChange, runAfterResponse } from './background'

type AppEnv = { Bindings: Env; Variables: ApiVariables }
type ApiContext = Context<AppEnv>
type JsonObject = Record<string, unknown>

const app = new Hono<AppEnv>()
const encoder = new TextEncoder()
const MAX_BODY_BYTES = 16 * 1024
const COLORS = [
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#84cc16',
  '#22c55e',
  '#14b8a6',
  '#06b6d4',
  '#0ea5e9',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#a855f7',
  '#d946ef',
  '#ec4899',
  '#f43f5e',
  '#64748b',
]
const TEAM_ICONS = ['pinball', 'trophy', 'star', 'crown', 'jackpot', 'target', 'multiball']
const RULE_KINDS = [
  'one_ball',
  'one_minute',
  'start_multiball',
  'start_mission',
  'duo_blindfolded',
  'duo_one_ball_each',
  'duo_one_flipper_each',
  'duo_switch',
  'limited_flips',
  'one_handed',
  'rush_to_target',
  'dead_flipper',
  'closest_to_target',
  'lowest_score',
  'custom',
] as const
const PLAY_TYPES = ['single', 'duo'] as const
const TABLE_SETUPS = ['one_player', 'two_player', 'four_player'] as const
const MEASUREMENTS = ['score', 'time'] as const
const WINNING_METHODS = ['highest', 'lowest', 'closest'] as const
const EXTRA_BALL_RULES = ['play', 'dont_play', 'just_plunge'] as const

interface TournamentRow {
  id: number
  next_round_number: number
}

interface PlayerRow {
  id: number
  tournament_id: number
  name: string
  icon_key: string | null
  created_at: string
  updated_at: string
}

interface TeamRow {
  id: number
  tournament_id: number
  team_name: string
  color_hex: string
  icon_key: string
  is_dummy: number
  created_at: string
  updated_at: string
}

interface TeamMemberRow {
  player_id: number
  member_slot: number
  name: string
  icon_key: string | null
}

interface GroupRow {
  id: number
  tournament_id: number
  group_name: string
  sort_order: number
  created_at: string
  updated_at: string | null
}

interface LibraryTableRow {
  id: number
  table_name: string
  is_active: number
  created_at: string
  updated_at: string | null
}

interface GameTypeRow {
  id: number
  name: string
  short_description: string
  short_description_nl: string
  rule_kind: (typeof RULE_KINDS)[number]
  is_active: number
  play_type: (typeof PLAY_TYPES)[number]
  table_game_setup: (typeof TABLE_SETUPS)[number]
  measurement: (typeof MEASUREMENTS)[number]
  winning_method: (typeof WINNING_METHODS)[number]
  extra_ball_default: (typeof EXTRA_BALL_RULES)[number]
  settings_json: string
  created_at: string
  updated_at: string | null
}

interface RoundRow {
  id: number
  tournament_id: number
  round_number: number
  game_type_id: number | null
  game_type_name_snapshot: string
  game_type_description_snapshot: string
  game_type_description_nl_snapshot: string
  rule_kind_snapshot: string
  table_id: number | null
  table_name_snapshot: string
  play_type_snapshot: (typeof PLAY_TYPES)[number]
  table_game_setup_snapshot: (typeof TABLE_SETUPS)[number]
  measurement_snapshot: (typeof MEASUREMENTS)[number]
  winning_method_snapshot: (typeof WINNING_METHODS)[number]
  extra_ball_rule: (typeof EXTRA_BALL_RULES)[number]
  target_score: number | null
  type_settings_snapshot_json: string
  round_settings_json: string
  notes: string
  joker_eligible: number
  status: 'active' | 'cancelled'
  created_at: string
  updated_at: string | null
}

type BodyResult = { body: JsonObject } | { response: Response }

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function onlyKeys(body: JsonObject, keys: readonly string[]): boolean {
  return Object.keys(body).every((key) => keys.includes(key))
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
    if (!isObject(body)) throw new Error('Expected object')
    return { body }
  } catch {
    return { response: context.json({ error: 'Request body must be a JSON object.' }, 400) }
  }
}

function normalizeText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim().replace(/\s+/g, ' ')
  return text.length > 0 && text.length <= maxLength ? text : null
}

function validId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function pathId(context: ApiContext): number | null {
  const value = Number(context.req.param('id'))
  return validId(value) ? value : null
}

function validIcon(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 && /^[a-z0-9_]+$/.test(value)
}

function validColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-fA-F]{6}$/.test(value)
}

async function requireAdmin(context: ApiContext): Promise<Response | null> {
  return context.get('adminAuthenticated')
    ? null
    : context.json({ error: 'Admin authentication is required.' }, 403)
}

async function all<T>(db: D1Database, sql: string, ...values: unknown[]): Promise<T[]> {
  const result = await db.prepare(sql).bind(...values).all<T>()
  if (!result.success) throw new Error('Database query failed')
  return result.results ?? []
}

async function one<T>(
  db: D1Database,
  sql: string,
  ...values: unknown[]
): Promise<T | null> {
  return db.prepare(sql).bind(...values).first<T>()
}

async function run(db: D1Database, sql: string, ...values: unknown[]): Promise<number> {
  const result = await db.prepare(sql).bind(...values).run()
  if (!result.success) throw new Error('Database update failed')
  return result.meta?.changes ?? 0
}

async function batch(db: D1Database, statements: ReturnType<D1Database['prepare']>[]) {
  const results = await db.batch(statements)
  if (results.some((result) => !result.success)) {
    throw new Error('Database transaction failed')
  }
  return results
}

async function getTournament(db: D1Database): Promise<TournamentRow | null> {
  return one<TournamentRow>(
    db,
    `SELECT id, next_round_number FROM tournaments
      WHERE singleton_key = 'active' LIMIT 1`,
  )
}

async function requireTournament(context: ApiContext): Promise<TournamentRow | Response> {
  const tournament = await getTournament(context.env.tournament)
  return tournament ?? context.json({ error: 'No tournament exists.' }, 404)
}

function isResponse(value: TournamentRow | Response): value is Response {
  return value instanceof Response
}

function addDummyMaintenance(
  db: D1Database,
  tournamentId: number,
  now: string,
): ReturnType<D1Database['prepare']>[] {
  return [
    db
      .prepare(
        `INSERT INTO teams
           (tournament_id, team_name, color_hex, icon_key, is_dummy, created_at, updated_at)
         SELECT ?, 'The Dummies', '#9ca3af', 'dummy', 1, ?, ?
          WHERE (SELECT COUNT(*) FROM teams WHERE tournament_id = ? AND is_dummy = 0) % 2 = 1
            AND NOT EXISTS (
              SELECT 1 FROM teams WHERE tournament_id = ? AND is_dummy = 1
            )`,
      )
      .bind(tournamentId, now, now, tournamentId, tournamentId),
    db
      .prepare(
        `DELETE FROM teams
          WHERE tournament_id = ? AND is_dummy = 1
            AND (SELECT COUNT(*) FROM teams WHERE tournament_id = ? AND is_dummy = 0) % 2 = 0`,
      )
      .bind(tournamentId, tournamentId),
  ]
}

async function getPlayer(
  db: D1Database,
  tournamentId: number,
  playerId: number,
): Promise<PlayerRow | null> {
  return one<PlayerRow>(
    db,
    `SELECT id, tournament_id, name, icon_key, created_at, updated_at
       FROM players WHERE tournament_id = ? AND id = ?`,
    tournamentId,
    playerId,
  )
}

async function hasPlayerName(
  db: D1Database,
  tournamentId: number,
  name: string,
  exceptId?: number,
): Promise<boolean> {
  const row = await one<{ id: number }>(
    db,
    `SELECT id FROM players
      WHERE tournament_id = ? AND lower(trim(name)) = lower(trim(?))
        AND (? IS NULL OR id != ?)
      LIMIT 1`,
    tournamentId,
    name,
    exceptId ?? null,
    exceptId ?? null,
  )
  return row !== null
}

function publicPlayer(row: PlayerRow) {
  return { id: row.id, name: row.name, iconKey: row.icon_key }
}

async function getTeam(
  db: D1Database,
  tournamentId: number,
  teamId: number,
) {
  const team = await one<TeamRow>(
    db,
    `SELECT id, tournament_id, team_name, color_hex, icon_key, is_dummy, created_at, updated_at
       FROM teams WHERE tournament_id = ? AND id = ?`,
    tournamentId,
    teamId,
  )
  if (!team) return null
  const members = await all<TeamMemberRow>(
    db,
    `SELECT tm.player_id, tm.member_slot, p.name, p.icon_key
       FROM team_members tm JOIN players p ON p.id = tm.player_id
      WHERE tm.tournament_id = ? AND tm.team_id = ?
      ORDER BY tm.member_slot`,
    tournamentId,
    teamId,
  )
  return {
    id: team.id,
    name: team.team_name,
    colorHex: team.color_hex,
    iconKey: team.icon_key,
    isDummy: Boolean(team.is_dummy),
    members: members.map((member) => ({
      id: member.player_id,
      name: member.name,
      iconKey: member.icon_key,
      slot: member.member_slot,
    })),
  }
}

async function teamNameInUse(
  db: D1Database,
  tournamentId: number,
  name: string,
  exceptId?: number,
): Promise<boolean> {
  const row = await one<{ id: number }>(
    db,
    `SELECT id FROM teams
      WHERE tournament_id = ? AND lower(team_name) = lower(?)
        AND (? IS NULL OR id != ?)
      LIMIT 1`,
    tournamentId,
    name,
    exceptId ?? null,
    exceptId ?? null,
  )
  return row !== null
}

async function generatedTeamName(
  db: D1Database,
  tournamentId: number,
  exceptId?: number,
): Promise<string> {
  const row = await one<{ count: number }>(
    db,
    'SELECT COUNT(*) AS count FROM teams WHERE tournament_id = ? AND is_dummy = 0',
    tournamentId,
  )
  let number = (row?.count ?? 0) + 1
  let name = `Team ${number}`
  while (await teamNameInUse(db, tournamentId, name, exceptId)) {
    number += 1
    name = `Team ${number}`
  }
  return name
}

async function validateTeamPlayers(
  db: D1Database,
  tournamentId: number,
  teamId: number | null,
  playerIds: Array<number | null>,
): Promise<string | null> {
  const activeIds = playerIds.filter((id): id is number => id !== null)
  if (new Set(activeIds).size !== activeIds.length) return 'A player cannot fill both team slots.'
  for (const playerId of activeIds) {
    const player = await getPlayer(db, tournamentId, playerId)
    if (!player) return 'Each selected player must belong to this tournament.'
    const existing = await one<{ team_id: number }>(
      db,
      `SELECT team_id FROM team_members
        WHERE tournament_id = ? AND player_id = ? AND (? IS NULL OR team_id != ?)
        LIMIT 1`,
      tournamentId,
      playerId,
      teamId,
      teamId,
    )
    if (existing) return 'A player can belong to only one team.'
  }
  return null
}

app.get('/api/players', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const rows = await all<
    PlayerRow & { team_name: string | null; jokers_used: number }
  >(
    context.env.tournament,
    `SELECT p.id, p.tournament_id, p.name, p.icon_key, p.created_at, p.updated_at,
            t.team_name,
            (SELECT COUNT(*) FROM joker_allocations j WHERE j.player_id = p.id) AS jokers_used
       FROM players p
       LEFT JOIN team_members tm ON tm.player_id = p.id
       LEFT JOIN teams t ON t.id = tm.team_id
      WHERE p.tournament_id = ?
      ORDER BY p.name COLLATE NOCASE, p.id`,
    tournament.id,
  )
  return context.json({
    players: rows.map((row) => ({
      ...publicPlayer(row),
      teamName: row.team_name,
      jokersUsed: row.jokers_used,
    })),
  })
})

app.post('/api/players', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['name'])) {
    return context.json({ error: 'Only name is accepted.' }, 400)
  }
  const name = normalizeText(parsed.body.name, 60)
  if (!name) return context.json({ error: 'Player name must be 1–60 characters.' }, 400)
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  if (await hasPlayerName(context.env.tournament, tournament.id, name)) {
    return context.json({ error: 'A player with this name already exists.' }, 409)
  }
  const now = new Date().toISOString()
  const inserted = await context.env.tournament
    .prepare(
      `INSERT INTO players (tournament_id, name, created_at, updated_at)
       VALUES (?, ?, ?, ?) RETURNING id`,
    )
    .bind(tournament.id, name, now, now)
    .first<{ id: number }>()
  if (!inserted) throw new Error('Player creation did not produce a row')
  const player = await getPlayer(context.env.tournament, tournament.id, inserted.id)
  if (!player) throw new Error('Created player could not be read')
  return context.json({ player: publicPlayer(player) }, 201)
})

app.patch('/api/players/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const playerId = pathId(context)
  if (!playerId) return context.json({ error: 'Player id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['name', 'iconKey'])) {
    return context.json({ error: 'Only name and iconKey are accepted.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const current = await getPlayer(context.env.tournament, tournament.id, playerId)
  if (!current) return context.json({ error: 'Player does not belong to this tournament.' }, 404)

  const changes: string[] = []
  const values: unknown[] = []
  if (Object.hasOwn(parsed.body, 'name')) {
    const name = normalizeText(parsed.body.name, 60)
    if (!name) return context.json({ error: 'Player name must be 1–60 characters.' }, 400)
    if (await hasPlayerName(context.env.tournament, tournament.id, name, playerId)) {
      return context.json({ error: 'A player with this name already exists.' }, 409)
    }
    changes.push('name = ?')
    values.push(name)
  }
  if (Object.hasOwn(parsed.body, 'iconKey')) {
    if (parsed.body.iconKey !== null && !validIcon(parsed.body.iconKey)) {
      return context.json({ error: 'Player icon key is invalid.' }, 400)
    }
    changes.push('icon_key = ?')
    values.push(parsed.body.iconKey)
  }
  if (changes.length === 0) {
    return context.json({ error: 'Provide a name or iconKey to update.' }, 400)
  }
  values.push(new Date().toISOString(), tournament.id, playerId)
  await run(
    context.env.tournament,
    `UPDATE players SET ${changes.join(', ')}, updated_at = ?
      WHERE tournament_id = ? AND id = ?`,
    ...values,
  )
  const updated = await getPlayer(context.env.tournament, tournament.id, playerId)
  if (!updated) throw new Error('Updated player could not be read')
  await runAfterResponse(context, () => afterChange(context, context.env.tournament))
  return context.json({ player: publicPlayer(updated) })
})

app.delete('/api/players/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const playerId = pathId(context)
  if (!playerId) return context.json({ error: 'Player id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to delete this player.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const player = await getPlayer(context.env.tournament, tournament.id, playerId)
  if (!player) return context.json({ error: 'Player does not belong to this tournament.' }, 404)
  const [member, resultCount, jokerCount] = await Promise.all([
    one<{ team_id: number; member_count: number; team_name: string }>(
      context.env.tournament,
      `SELECT tm.team_id, t.team_name,
              (SELECT COUNT(*) FROM team_members m WHERE m.team_id = tm.team_id) AS member_count
         FROM team_members tm JOIN teams t ON t.id = tm.team_id
        WHERE tm.tournament_id = ? AND tm.player_id = ? LIMIT 1`,
      tournament.id,
      playerId,
    ),
    one<{ count: number }>(
      context.env.tournament,
      'SELECT COUNT(*) AS count FROM results WHERE tournament_id = ? AND player_id = ?',
      tournament.id,
      playerId,
    ),
    one<{ count: number }>(
      context.env.tournament,
      'SELECT COUNT(*) AS count FROM joker_allocations WHERE tournament_id = ? AND player_id = ?',
      tournament.id,
      playerId,
    ),
  ])
  await run(
    context.env.tournament,
    'DELETE FROM players WHERE tournament_id = ? AND id = ?',
    tournament.id,
    playerId,
  )
  return context.json({
    deleted: true,
    impact: {
      teamName: member?.team_name ?? null,
      teamBecomesIncomplete: member?.member_count === 2,
      resultsDeleted: resultCount?.count ?? 0,
      jokersDeleted: jokerCount?.count ?? 0,
    },
  })
})

app.get('/api/teams', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const rows = await all<TeamRow>(
    context.env.tournament,
    `SELECT id, tournament_id, team_name, color_hex, icon_key, is_dummy, created_at, updated_at
       FROM teams WHERE tournament_id = ?
      ORDER BY is_dummy, team_name COLLATE NOCASE, id`,
    tournament.id,
  )
  const teams = await Promise.all(
    rows.map((row) => getTeam(context.env.tournament, tournament.id, row.id)),
  )
  return context.json({ teams: teams.filter((team) => team !== null) })
})

app.post('/api/teams', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['name', 'colorHex', 'iconKey', 'player1Id', 'player2Id'])) {
    return context.json({ error: 'Team fields are invalid.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const realTeams = await all<{ id: number; team_name: string }>(
    context.env.tournament,
    'SELECT id, team_name FROM teams WHERE tournament_id = ? AND is_dummy = 0 ORDER BY id',
    tournament.id,
  )
  let name: string
  if (
    parsed.body.name === undefined ||
    (typeof parsed.body.name === 'string' && parsed.body.name.trim() === '')
  ) {
    name = await generatedTeamName(context.env.tournament, tournament.id)
  } else {
    const normalized = normalizeText(parsed.body.name, 80)
    if (!normalized) return context.json({ error: 'Team name must be 1–80 characters.' }, 400)
    name = normalized
  }
  if (name.toLocaleLowerCase() === 'the dummies') {
    return context.json({ error: 'The Dummies is a reserved automatic team name.' }, 400)
  }
  if (await teamNameInUse(context.env.tournament, tournament.id, name)) {
    return context.json({ error: 'A team with this name already exists.' }, 409)
  }

  const slot1 = parsed.body.player1Id === undefined ? null : parsed.body.player1Id
  const slot2 = parsed.body.player2Id === undefined ? null : parsed.body.player2Id
  if ((slot1 !== null && !validId(slot1)) || (slot2 !== null && !validId(slot2))) {
    return context.json({ error: 'Player ids must be positive integers or null.' }, 400)
  }
  const invalidPlayers = await validateTeamPlayers(
    context.env.tournament,
    tournament.id,
    null,
    [slot1, slot2],
  )
  if (invalidPlayers) return context.json({ error: invalidPlayers }, 400)

  const now = new Date().toISOString()
  const color =
    parsed.body.colorHex === undefined
      ? COLORS[realTeams.length % COLORS.length]
      : parsed.body.colorHex
  const icon =
    parsed.body.iconKey === undefined
      ? TEAM_ICONS[realTeams.length % TEAM_ICONS.length]
      : parsed.body.iconKey
  if (!validColor(color)) return context.json({ error: 'Team colour must be a #RRGGBB value.' }, 400)
  if (!validIcon(icon)) return context.json({ error: 'Team icon key is invalid.' }, 400)

  const statements = [
    context.env.tournament
      .prepare(
        `INSERT INTO teams
           (tournament_id, team_name, color_hex, icon_key, is_dummy, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?)`,
      )
      .bind(tournament.id, name, color, icon, now, now),
  ]
  if (slot1 !== null) {
    statements.push(
      context.env.tournament
        .prepare(
          `INSERT INTO team_members (tournament_id, team_id, player_id, member_slot)
           SELECT ?, id, ?, 1 FROM teams WHERE tournament_id = ? AND team_name = ?`,
        )
        .bind(tournament.id, slot1, tournament.id, name),
    )
  }
  if (slot2 !== null) {
    statements.push(
      context.env.tournament
        .prepare(
          `INSERT INTO team_members (tournament_id, team_id, player_id, member_slot)
           SELECT ?, id, ?, 2 FROM teams WHERE tournament_id = ? AND team_name = ?`,
        )
        .bind(tournament.id, slot2, tournament.id, name),
    )
  }
  statements.push(...addDummyMaintenance(context.env.tournament, tournament.id, now))
  await batch(context.env.tournament, statements)
  const row = await one<{ id: number }>(
    context.env.tournament,
    'SELECT id FROM teams WHERE tournament_id = ? AND team_name = ?',
    tournament.id,
    name,
  )
  if (!row) throw new Error('Created team could not be read')
  const team = await getTeam(context.env.tournament, tournament.id, row.id)
  return context.json({ team }, 201)
})

app.patch('/api/teams/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const teamId = pathId(context)
  if (!teamId) return context.json({ error: 'Team id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (
    !onlyKeys(parsed.body, [
      'name',
      'colorHex',
      'iconKey',
      'player1Id',
      'player2Id',
      'confirm',
    ])
  ) {
    return context.json({ error: 'Team fields are invalid.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const current = await getTeam(context.env.tournament, tournament.id, teamId)
  if (!current) return context.json({ error: 'Team does not belong to this tournament.' }, 404)
  if (current.isDummy) return context.json({ error: 'The Dummies team is managed automatically.' }, 409)

  let name = current.name
  if (Object.hasOwn(parsed.body, 'name')) {
    if (typeof parsed.body.name === 'string' && parsed.body.name.trim() === '') {
      name = await generatedTeamName(context.env.tournament, tournament.id, teamId)
    } else {
      const normalized = normalizeText(parsed.body.name, 80)
      if (!normalized) return context.json({ error: 'Team name must be 1–80 characters.' }, 400)
      name = normalized
    }
    if (name.toLocaleLowerCase() === 'the dummies') {
      return context.json({ error: 'The Dummies is a reserved automatic team name.' }, 400)
    }
    if (await teamNameInUse(context.env.tournament, tournament.id, name, teamId)) {
      return context.json({ error: 'A team with this name already exists.' }, 409)
    }
  }
  const color = Object.hasOwn(parsed.body, 'colorHex') ? parsed.body.colorHex : current.colorHex
  const icon = Object.hasOwn(parsed.body, 'iconKey') ? parsed.body.iconKey : current.iconKey
  if (!validColor(color)) return context.json({ error: 'Team colour must be a #RRGGBB value.' }, 400)
  if (!validIcon(icon)) return context.json({ error: 'Team icon key is invalid.' }, 400)

  const slot1 = Object.hasOwn(parsed.body, 'player1Id')
    ? parsed.body.player1Id
    : current.members.find((member) => member.slot === 1)?.id ?? null
  const slot2 = Object.hasOwn(parsed.body, 'player2Id')
    ? parsed.body.player2Id
    : current.members.find((member) => member.slot === 2)?.id ?? null
  if ((slot1 !== null && !validId(slot1)) || (slot2 !== null && !validId(slot2))) {
    return context.json({ error: 'Player ids must be positive integers or null.' }, 400)
  }
  const invalidPlayers = await validateTeamPlayers(
    context.env.tournament,
    tournament.id,
    teamId,
    [slot1, slot2],
  )
  if (invalidPlayers) return context.json({ error: invalidPlayers }, 400)

  const assignmentsChanged =
    slot1 !== (current.members.find((member) => member.slot === 1)?.id ?? null) ||
    slot2 !== (current.members.find((member) => member.slot === 2)?.id ?? null)
  if (assignmentsChanged && parsed.body.confirm !== true) {
    return context.json(
      { error: 'Set confirm to true to change this team’s players.' },
      400,
    )
  }
  const now = new Date().toISOString()
  const statements = [
    context.env.tournament
      .prepare(
        `UPDATE teams SET team_name = ?, color_hex = ?, icon_key = ?, updated_at = ?
          WHERE tournament_id = ? AND id = ? AND is_dummy = 0`,
      )
      .bind(name, color, icon, now, tournament.id, teamId),
  ]
  if (assignmentsChanged) {
    statements.push(
      context.env.tournament
        .prepare('DELETE FROM team_members WHERE tournament_id = ? AND team_id = ?')
        .bind(tournament.id, teamId),
    )
    if (slot1 !== null) {
      statements.push(
        context.env.tournament
          .prepare(
            `INSERT INTO team_members (tournament_id, team_id, player_id, member_slot)
             VALUES (?, ?, ?, 1)`,
          )
          .bind(tournament.id, teamId, slot1),
      )
    }
    if (slot2 !== null) {
      statements.push(
        context.env.tournament
          .prepare(
            `INSERT INTO team_members (tournament_id, team_id, player_id, member_slot)
             VALUES (?, ?, ?, 2)`,
          )
          .bind(tournament.id, teamId, slot2),
      )
    }
  }
  statements.push(...addDummyMaintenance(context.env.tournament, tournament.id, now))
  await batch(context.env.tournament, statements)
  return context.json({ team: await getTeam(context.env.tournament, tournament.id, teamId) })
})

app.delete('/api/teams/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const teamId = pathId(context)
  if (!teamId) return context.json({ error: 'Team id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to delete this team.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const team = await getTeam(context.env.tournament, tournament.id, teamId)
  if (!team) return context.json({ error: 'Team does not belong to this tournament.' }, 404)
  if (team.isDummy) return context.json({ error: 'The Dummies team is managed automatically.' }, 409)
  const [groups, results, jokers] = await Promise.all([
    one<{ count: number }>(
      context.env.tournament,
      'SELECT COUNT(*) AS count FROM group_teams WHERE tournament_id = ? AND team_id = ?',
      tournament.id,
      teamId,
    ),
    one<{ count: number }>(
      context.env.tournament,
      `SELECT COUNT(*) AS count FROM results
        WHERE tournament_id = ? AND team_id = ?`,
      tournament.id,
      teamId,
    ),
    one<{ count: number }>(
      context.env.tournament,
      'SELECT COUNT(*) AS count FROM joker_allocations WHERE tournament_id = ? AND team_id = ?',
      tournament.id,
      teamId,
    ),
  ])
  const now = new Date().toISOString()
  const statements = [
    context.env.tournament
      .prepare('DELETE FROM teams WHERE tournament_id = ? AND id = ? AND is_dummy = 0')
      .bind(tournament.id, teamId),
    ...addDummyMaintenance(context.env.tournament, tournament.id, now),
  ]
  await batch(context.env.tournament, statements)
  return context.json({
    deleted: true,
    impact: {
      groupAssignmentsDeleted: groups?.count ?? 0,
      duoResultsDeleted: results?.count ?? 0,
      jokersDeleted: jokers?.count ?? 0,
    },
  })
})

async function groupNameInUse(
  db: D1Database,
  tournamentId: number,
  name: string,
  exceptId?: number,
): Promise<boolean> {
  const row = await one<{ id: number }>(
    db,
    `SELECT id FROM tournament_groups
      WHERE tournament_id = ? AND lower(group_name) = lower(?)
        AND (? IS NULL OR id != ?)
      LIMIT 1`,
    tournamentId,
    name,
    exceptId ?? null,
    exceptId ?? null,
  )
  return row !== null
}

function alphabeticGroupName(index: number): string {
  let value = index + 1
  let name = ''
  while (value > 0) {
    value -= 1
    name = String.fromCharCode(65 + (value % 26)) + name
    value = Math.floor(value / 26)
  }
  return `Group ${name}`
}

async function generatedGroupName(
  db: D1Database,
  tournamentId: number,
): Promise<string> {
  const rows = await all<{ group_name: string }>(
    db,
    'SELECT group_name FROM tournament_groups WHERE tournament_id = ?',
    tournamentId,
  )
  const names = new Set(rows.map((row) => row.group_name.toLocaleLowerCase()))
  let index = 0
  while (names.has(alphabeticGroupName(index).toLocaleLowerCase())) index += 1
  return alphabeticGroupName(index)
}

async function validateGroupTeams(
  db: D1Database,
  tournamentId: number,
  groupId: number | null,
  value: unknown,
): Promise<{ ids: number[]; moved: number[] } | { error: string }> {
  // A group holds 0–2 teams; a team assigned elsewhere is moved out of its old group.
  if (value === undefined) return { ids: [], moved: [] }
  if (!Array.isArray(value) || value.length > 2 || !value.every(validId)) {
    return { error: 'Assign at most two team ids to a group.' }
  }
  const ids = value as number[]
  if (new Set(ids).size !== ids.length) return { error: 'A team can only occupy one group slot.' }
  if (ids.length === 0) return { ids, moved: [] }
  const placeholders = ids.map(() => '?').join(',')
  const rows = await all<{ id: number }>(
    db,
    `SELECT id FROM teams WHERE tournament_id = ? AND id IN (${placeholders})`,
    tournamentId,
    ...ids,
  )
  if (rows.length !== ids.length) return { error: 'Every team must belong to this tournament.' }
  const assignments = await all<{ team_id: number; group_id: number }>(
    db,
    `SELECT team_id, group_id FROM group_teams
      WHERE tournament_id = ? AND team_id IN (${placeholders})
        AND (? IS NULL OR group_id != ?)`,
    tournamentId,
    ...ids,
    groupId,
    groupId,
  )
  return { ids, moved: assignments.map((row) => row.team_id) }
}

function moveOutStatements(db: D1Database, tournamentId: number, teamIds: number[]) {
  return teamIds.map((teamId) =>
    db.prepare('DELETE FROM group_teams WHERE tournament_id = ? AND team_id = ?').bind(tournamentId, teamId),
  )
}

async function getGroup(db: D1Database, tournamentId: number, groupId: number) {
  const group = await one<GroupRow>(
    db,
    `SELECT id, tournament_id, group_name, sort_order, created_at, updated_at
       FROM tournament_groups WHERE tournament_id = ? AND id = ?`,
    tournamentId,
    groupId,
  )
  if (!group) return null
  const teams = await all<{ team_id: number; sort_order: number }>(
    db,
    `SELECT team_id, sort_order FROM group_teams
      WHERE tournament_id = ? AND group_id = ? ORDER BY sort_order, id`,
    tournamentId,
    groupId,
  )
  const assignedTeams = await Promise.all(
    teams.map(async ({ team_id }) => {
      const team = await getTeam(db, tournamentId, team_id)
      return team ? { ...team, sortOrder: teams.find((row) => row.team_id === team_id)?.sort_order ?? 0 } : null
    }),
  )
  return {
    id: group.id,
    name: group.group_name,
    sortOrder: group.sort_order,
    teams: assignedTeams.filter((team) => team !== null),
  }
}

app.get('/api/groups', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const groups = await all<{ id: number }>(
    context.env.tournament,
    'SELECT id FROM tournament_groups WHERE tournament_id = ? ORDER BY sort_order, id',
    tournament.id,
  )
  return context.json({
    groups: await Promise.all(
      groups.map(({ id }) => getGroup(context.env.tournament, tournament.id, id)),
    ),
  })
})

app.post('/api/groups', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['name', 'teamIds'])) {
    return context.json({ error: 'Only name and teamIds are accepted.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const name =
    parsed.body.name === undefined ||
    (typeof parsed.body.name === 'string' && parsed.body.name.trim() === '')
      ? await generatedGroupName(context.env.tournament, tournament.id)
      : normalizeText(parsed.body.name, 40)
  if (!name) return context.json({ error: 'Group name must be 1–40 characters.' }, 400)
  if (await groupNameInUse(context.env.tournament, tournament.id, name)) {
    return context.json({ error: 'A group with this name already exists.' }, 409)
  }
  const assignment = await validateGroupTeams(
    context.env.tournament,
    tournament.id,
    null,
    parsed.body.teamIds,
  )
  if ('error' in assignment) return context.json({ error: assignment.error }, 400)
  const currentOrder = await one<{ next_order: number }>(
    context.env.tournament,
    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM tournament_groups WHERE tournament_id = ?',
    tournament.id,
  )
  const rounds = await all<{ id: number }>(
    context.env.tournament,
    'SELECT id FROM rounds WHERE tournament_id = ? ORDER BY round_number, id',
    tournament.id,
  )
  const now = new Date().toISOString()
  const statements = [
    context.env.tournament
      .prepare(
        `INSERT INTO tournament_groups (tournament_id, group_name, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(tournament.id, name, currentOrder?.next_order ?? 0, now, now),
    ...moveOutStatements(context.env.tournament, tournament.id, assignment.moved),
    ...assignment.ids.map((teamId, index) =>
      context.env.tournament
        .prepare(
          `INSERT INTO group_teams (tournament_id, group_id, team_id, sort_order)
           SELECT ?, id, ?, ? FROM tournament_groups
            WHERE tournament_id = ? AND group_name = ?`,
        )
        .bind(tournament.id, teamId, index, tournament.id, name),
    ),
    ...rounds.map((round) =>
      context.env.tournament
        .prepare(
          `INSERT INTO round_group_status
             (tournament_id, round_id, group_id, status, playing_order_json, order_seed, updated_at)
           SELECT ?, ?, id, 'not_started', '[]', ?, ?
             FROM tournament_groups WHERE tournament_id = ? AND group_name = ?`,
        )
        .bind(
          tournament.id,
          round.id,
          crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff,
          now,
          tournament.id,
          name,
        ),
    ),
  ]
  await batch(context.env.tournament, statements)
  const group = await one<{ id: number }>(
    context.env.tournament,
    'SELECT id FROM tournament_groups WHERE tournament_id = ? AND group_name = ?',
    tournament.id,
    name,
  )
  if (!group) throw new Error('Created group could not be read')
  await runAfterResponse(context, () => afterChange(context, context.env.tournament, { reevaluateQueue: true }))
  return context.json(
    { group: await getGroup(context.env.tournament, tournament.id, group.id) },
    201,
  )
})

app.patch('/api/groups/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const groupId = pathId(context)
  if (!groupId) return context.json({ error: 'Group id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['name', 'sortOrder', 'teamIds', 'confirm'])) {
    return context.json({ error: 'Group fields are invalid.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const current = await getGroup(context.env.tournament, tournament.id, groupId)
  if (!current) return context.json({ error: 'Group does not belong to this tournament.' }, 404)

  let name = current.name
  if (Object.hasOwn(parsed.body, 'name')) {
    const normalized = normalizeText(parsed.body.name, 40)
    if (!normalized) return context.json({ error: 'Group name must be 1–40 characters.' }, 400)
    name = normalized
    if (await groupNameInUse(context.env.tournament, tournament.id, name, groupId)) {
      return context.json({ error: 'A group with this name already exists.' }, 409)
    }
  }
  let sortOrder = current.sortOrder
  if (Object.hasOwn(parsed.body, 'sortOrder')) {
    if (
      typeof parsed.body.sortOrder !== 'number' ||
      !Number.isSafeInteger(parsed.body.sortOrder) ||
      parsed.body.sortOrder < 0
    ) {
      return context.json({ error: 'sortOrder must be a non-negative integer.' }, 400)
    }
    sortOrder = parsed.body.sortOrder
  }

  let teamIds = current.teams.map((team) => team.id)
  let moved: number[] = []
  if (Object.hasOwn(parsed.body, 'teamIds')) {
    const assignment = await validateGroupTeams(
      context.env.tournament,
      tournament.id,
      groupId,
      parsed.body.teamIds,
    )
    if ('error' in assignment) return context.json({ error: assignment.error }, 400)
    teamIds = assignment.ids
    moved = assignment.moved
  }
  const assignmentsChanged =
    teamIds.length !== current.teams.length ||
    teamIds.some((id, index) => id !== current.teams[index]?.id)
  if (assignmentsChanged && parsed.body.confirm !== true) {
    return context.json(
      { error: 'Set confirm to true to change this group’s team assignments.' },
      400,
    )
  }

  const now = new Date().toISOString()
  const statements = [
    context.env.tournament
      .prepare(
        `UPDATE tournament_groups SET group_name = ?, sort_order = ?, updated_at = ?
          WHERE tournament_id = ? AND id = ?`,
      )
      .bind(name, sortOrder, now, tournament.id, groupId),
  ]
  if (assignmentsChanged) {
    statements.push(
      context.env.tournament
        .prepare('DELETE FROM group_teams WHERE tournament_id = ? AND group_id = ?')
        .bind(tournament.id, groupId),
      ...moveOutStatements(context.env.tournament, tournament.id, moved),
      ...teamIds.map((teamId, index) =>
        context.env.tournament
          .prepare(
            `INSERT INTO group_teams (tournament_id, group_id, team_id, sort_order)
             VALUES (?, ?, ?, ?)`,
          )
          .bind(tournament.id, groupId, teamId, index),
      ),
    )
  }
  await batch(context.env.tournament, statements)
  if (assignmentsChanged) {
    await runAfterResponse(context, () => afterChange(context, context.env.tournament, { reevaluateQueue: true }))
  }
  return context.json({ group: await getGroup(context.env.tournament, tournament.id, groupId) })
})

app.delete('/api/groups/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const groupId = pathId(context)
  if (!groupId) return context.json({ error: 'Group id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to delete this group.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const group = await getGroup(context.env.tournament, tournament.id, groupId)
  if (!group) return context.json({ error: 'Group does not belong to this tournament.' }, 404)
  const [results, rounds] = await Promise.all([
    one<{ count: number }>(
      context.env.tournament,
      'SELECT COUNT(*) AS count FROM results WHERE tournament_id = ? AND group_id = ?',
      tournament.id,
      groupId,
    ),
    one<{ count: number }>(
      context.env.tournament,
      'SELECT COUNT(*) AS count FROM round_group_status WHERE tournament_id = ? AND group_id = ?',
      tournament.id,
      groupId,
    ),
  ])
  await run(
    context.env.tournament,
    'DELETE FROM tournament_groups WHERE tournament_id = ? AND id = ?',
    tournament.id,
    groupId,
  )
  await runAfterResponse(context, () => afterChange(context, context.env.tournament, { reevaluateQueue: true }))
  return context.json({
    deleted: true,
    impact: { resultsDeleted: results?.count ?? 0, roundStatusesDeleted: rounds?.count ?? 0 },
  })
})

async function getLibraryTable(db: D1Database, tableId: number): Promise<LibraryTableRow | null> {
  return one<LibraryTableRow>(
    db,
    'SELECT id, table_name, is_active, created_at, updated_at FROM tables_library WHERE id = ?',
    tableId,
  )
}

async function duplicateTableName(
  db: D1Database,
  name: string,
  exceptId?: number,
): Promise<boolean> {
  return (
    (await one<{ id: number }>(
      db,
      `SELECT id FROM tables_library
        WHERE lower(table_name) = lower(?) AND (? IS NULL OR id != ?) LIMIT 1`,
      name,
      exceptId ?? null,
      exceptId ?? null,
    )) !== null
  )
}

function publicTable(row: LibraryTableRow) {
  return { id: row.id, name: row.table_name, isActive: Boolean(row.is_active) }
}

app.get('/api/tables', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const rows = await all<LibraryTableRow & { used_by_rounds: number }>(
    context.env.tournament,
    `SELECT t.id, t.table_name, t.is_active, t.created_at, t.updated_at,
            (SELECT COUNT(*) FROM rounds r WHERE r.table_id = t.id) AS used_by_rounds
       FROM tables_library t
      ORDER BY t.table_name COLLATE NOCASE, t.id`,
  )
  return context.json({
    tables: rows.map((row) => ({ ...publicTable(row), usedByRounds: row.used_by_rounds })),
  })
})

app.post('/api/tables', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['name', 'isActive'])) {
    return context.json({ error: 'Only name and isActive are accepted.' }, 400)
  }
  const name = normalizeText(parsed.body.name, 80)
  if (!name) return context.json({ error: 'Table name must be 1–80 characters.' }, 400)
  if (await duplicateTableName(context.env.tournament, name)) {
    return context.json({ error: 'A Table with this name already exists.' }, 409)
  }
  const isActive = parsed.body.isActive === undefined ? true : parsed.body.isActive
  if (typeof isActive !== 'boolean') {
    return context.json({ error: 'isActive must be a boolean.' }, 400)
  }
  const now = new Date().toISOString()
  const inserted = await context.env.tournament
    .prepare(
      `INSERT INTO tables_library (table_name, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?) RETURNING id`,
    )
    .bind(name, Number(isActive), now, now)
    .first<{ id: number }>()
  if (!inserted) throw new Error('Table creation did not produce a row')
  const table = await getLibraryTable(context.env.tournament, inserted.id)
  if (!table) throw new Error('Created Table could not be read')
  return context.json({ table: publicTable(table) }, 201)
})

app.patch('/api/tables/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const tableId = pathId(context)
  if (!tableId) return context.json({ error: 'Table id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['name', 'isActive'])) {
    return context.json({ error: 'Only name and isActive are accepted.' }, 400)
  }
  const current = await getLibraryTable(context.env.tournament, tableId)
  if (!current) return context.json({ error: 'Table does not exist.' }, 404)
  const name = Object.hasOwn(parsed.body, 'name')
    ? normalizeText(parsed.body.name, 80)
    : current.table_name
  if (!name) return context.json({ error: 'Table name must be 1–80 characters.' }, 400)
  if (await duplicateTableName(context.env.tournament, name, tableId)) {
    return context.json({ error: 'A Table with this name already exists.' }, 409)
  }
  const isActive = Object.hasOwn(parsed.body, 'isActive')
    ? parsed.body.isActive
    : Boolean(current.is_active)
  if (typeof isActive !== 'boolean') {
    return context.json({ error: 'isActive must be a boolean.' }, 400)
  }
  if (name === current.table_name && isActive === Boolean(current.is_active)) {
    return context.json({ table: publicTable(current) })
  }
  await run(
    context.env.tournament,
    'UPDATE tables_library SET table_name = ?, is_active = ?, updated_at = ? WHERE id = ?',
    name,
    Number(isActive),
    new Date().toISOString(),
    tableId,
  )
  const updated = await getLibraryTable(context.env.tournament, tableId)
  if (!updated) throw new Error('Updated Table could not be read')
  return context.json({ table: publicTable(updated) })
})

app.delete('/api/tables/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const tableId = pathId(context)
  if (!tableId) return context.json({ error: 'Table id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to delete this Table.' }, 400)
  }
  const table = await getLibraryTable(context.env.tournament, tableId)
  if (!table) return context.json({ error: 'Table does not exist.' }, 404)
  const refs = await one<{ count: number }>(
    context.env.tournament,
    'SELECT COUNT(*) AS count FROM rounds WHERE table_id = ?',
    tableId,
  )
  if ((refs?.count ?? 0) > 0) {
    return context.json(
      { error: 'Used by rounds — deactivate it instead.', usedByRounds: refs?.count ?? 0 },
      409,
    )
  }
  await run(context.env.tournament, 'DELETE FROM tables_library WHERE id = ?', tableId)
  return context.json({ deleted: true })
})

type RuleKind = (typeof RULE_KINDS)[number]
type SettingRule =
  | { type: 'integer'; min: number; max: number; required?: boolean; multipleOf?: number }
  | { type: 'boolean'; required?: boolean }
  | { type: 'enum'; values: readonly string[]; required?: boolean }
  | { type: 'text'; maxLength: number }
type SettingsRules = Record<string, SettingRule>

const SETTING_RULES: Record<RuleKind, SettingsRules> = {
  one_ball: {},
  one_minute: {
    duration_seconds: { type: 'integer', min: 10, max: 600, required: true },
  },
  start_multiball: {
    max_time_ms: { type: 'integer', min: 1000, max: 900000, required: true, multipleOf: 1000 },
    failure_time_ms: { type: 'integer', min: 1000, max: 900000, required: true, multipleOf: 1000 },
    multiball_name: { type: 'text', maxLength: 120 },
  },
  start_mission: {
    max_time_ms: { type: 'integer', min: 1000, max: 900000, required: true, multipleOf: 1000 },
    failure_time_ms: { type: 'integer', min: 1000, max: 900000, required: true, multipleOf: 1000 },
    mission_name: { type: 'text', maxLength: 120 },
  },
  duo_blindfolded: {
    blindfold_requirement: {
      type: 'enum',
      values: ['each_player_one_complete_ball'],
      required: true,
    },
  },
  duo_one_ball_each: {},
  duo_one_flipper_each: {
    left_right_assignment: { type: 'enum', values: ['one_each'], required: true },
    switch_allowed: { type: 'boolean', required: true },
  },
  duo_switch: {
    switch_interval_seconds: { type: 'integer', min: 10, max: 50, required: true },
  },
  limited_flips: {
    default_flip_limit: { type: 'integer', min: 1, max: 9999, required: true },
  },
  one_handed: {
    hand_rule: { type: 'enum', values: ['one_hand_entire_game'], required: true },
  },
  rush_to_target: {
    max_time_ms: { type: 'integer', min: 1000, max: 900000, required: true, multipleOf: 1000 },
    failure_time_ms: { type: 'integer', min: 1000, max: 900000, required: true, multipleOf: 1000 },
    timer_stop_rule: {
      type: 'enum',
      values: ['table_total_score_display'],
      required: true,
    },
  },
  dead_flipper: {
    one_flipper_per_ball: { type: 'boolean', required: true },
    side_switch_each_ball_allowed: { type: 'boolean', required: true },
    two_hand_nudging_allowed: { type: 'boolean', required: true },
  },
  closest_to_target: {
    distance_rule: { type: 'enum', values: ['absolute_difference'], required: true },
  },
  lowest_score: {},
  custom: {
    max_time_ms: { type: 'integer', min: 1000, max: 900000, multipleOf: 1000 },
    instructions: { type: 'text', maxLength: 500 },
  },
}

const DEFAULT_SETTINGS: Record<RuleKind, JsonObject> = {
  one_ball: {},
  one_minute: { duration_seconds: 60 },
  start_multiball: { max_time_ms: 900000, failure_time_ms: 900000 },
  start_mission: { max_time_ms: 900000, failure_time_ms: 900000 },
  duo_blindfolded: { blindfold_requirement: 'each_player_one_complete_ball' },
  duo_one_ball_each: {},
  duo_one_flipper_each: { left_right_assignment: 'one_each', switch_allowed: true },
  duo_switch: { switch_interval_seconds: 10 },
  limited_flips: { default_flip_limit: 20 },
  one_handed: { hand_rule: 'one_hand_entire_game' },
  rush_to_target: {
    max_time_ms: 900000,
    failure_time_ms: 900000,
    timer_stop_rule: 'table_total_score_display',
  },
  dead_flipper: {
    one_flipper_per_ball: true,
    side_switch_each_ball_allowed: true,
    two_hand_nudging_allowed: true,
  },
  closest_to_target: { distance_rule: 'absolute_difference' },
  lowest_score: {},
  custom: {},
}

function isRuleKind(value: unknown): value is RuleKind {
  return typeof value === 'string' && (RULE_KINDS as readonly string[]).includes(value)
}

function isOneOf<T extends readonly string[]>(value: unknown, values: T): value is T[number] {
  return typeof value === 'string' && values.includes(value)
}

function parseSettings(value: string): JsonObject | null {
  try {
    const parsed: unknown = JSON.parse(value)
    return isObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

function validateSettings(
  value: unknown,
  ruleKind: RuleKind,
  requireFields: boolean,
): { settings: JsonObject } | { error: string } {
  if (!isObject(value)) return { error: 'Settings must be a JSON object.' }
  const rules = SETTING_RULES[ruleKind]
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(rules, key)) return { error: `Unknown setting: ${key}.` }
  }
  for (const [key, rule] of Object.entries(rules)) {
    if (!Object.hasOwn(value, key)) {
      if (requireFields && 'required' in rule && rule.required) {
        return { error: `The ${key} setting is required.` }
      }
      continue
    }
    const current = value[key]
    if (
      rule.type === 'integer' &&
      (typeof current !== 'number' ||
        !Number.isSafeInteger(current) ||
        current < rule.min ||
        current > rule.max ||
        (rule.multipleOf !== undefined && current % rule.multipleOf !== 0))
    ) {
      return { error: `${key} must be an integer from ${rule.min} to ${rule.max}.` }
    }
    if (rule.type === 'boolean' && typeof current !== 'boolean') {
      return { error: `${key} must be a boolean.` }
    }
    if (rule.type === 'enum' && !isOneOf(current, rule.values)) {
      return { error: `${key} has an unsupported value.` }
    }
    if (
      rule.type === 'text' &&
      (typeof current !== 'string' || current.length > rule.maxLength)
    ) {
      return { error: `${key} must be text of at most ${rule.maxLength} characters.` }
    }
  }
  return { settings: value }
}

function parseGameTypeSettings(row: GameTypeRow): JsonObject {
  const settings = parseSettings(row.settings_json)
  if (!settings) throw new Error('Stored Game Type settings are invalid')
  return settings
}

function publicGameType(row: GameTypeRow, usedByRounds?: number) {
  return {
    id: row.id,
    name: row.name,
    shortDescription: row.short_description,
    shortDescriptionNl: row.short_description_nl,
    ruleKind: row.rule_kind,
    isActive: Boolean(row.is_active),
    playType: row.play_type,
    tableGameSetup: row.table_game_setup,
    measurement: row.measurement,
    winningMethod: row.winning_method,
    extraBallDefault: row.extra_ball_default,
    settings: parseGameTypeSettings(row),
    ...(usedByRounds === undefined ? {} : { usedByRounds }),
  }
}

async function getGameType(db: D1Database, gameTypeId: number): Promise<GameTypeRow | null> {
  return one<GameTypeRow>(
    db,
    `SELECT id, name, short_description, short_description_nl, rule_kind, is_active,
            play_type, table_game_setup, measurement, winning_method, extra_ball_default,
            settings_json, created_at, updated_at
       FROM game_types WHERE id = ?`,
    gameTypeId,
  )
}

async function duplicateGameTypeName(
  db: D1Database,
  name: string,
  exceptId?: number,
): Promise<boolean> {
  return (
    (await one<{ id: number }>(
      db,
      `SELECT id FROM game_types
        WHERE lower(name) = lower(?) AND (? IS NULL OR id != ?) LIMIT 1`,
      name,
      exceptId ?? null,
      exceptId ?? null,
    )) !== null
  )
}

function requiredEnum<T extends readonly string[]>(
  value: unknown,
  values: T,
): value is T[number] {
  return isOneOf(value, values)
}

function optionalShortDescription(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 300) return null
  return value.trim().replace(/\s+/g, ' ')
}

function validateGameTypeFields(
  fields: {
    name: unknown
    shortDescription: unknown
    shortDescriptionNl: unknown
    ruleKind: unknown
    isActive: unknown
    playType: unknown
    tableGameSetup: unknown
    measurement: unknown
    winningMethod: unknown
    extraBallDefault: unknown
    settings: unknown
  },
): { error: string } | { value: Omit<GameTypeRow, 'id' | 'created_at' | 'updated_at'> } {
  const name = normalizeText(fields.name, 80)
  if (!name) return { error: 'Game Type name must be 1–80 characters.' }
  const shortDescription = normalizeText(fields.shortDescription, 300)
  if (!shortDescription) {
    return { error: 'English short description must be 1–300 characters.' }
  }
  const shortDescriptionNl = optionalShortDescription(fields.shortDescriptionNl)
  if (shortDescriptionNl === null) {
    return { error: 'Dutch short description must be at most 300 characters.' }
  }
  if (!isRuleKind(fields.ruleKind)) return { error: 'ruleKind is unsupported.' }
  if (typeof fields.isActive !== 'boolean') return { error: 'isActive must be a boolean.' }
  if (!requiredEnum(fields.playType, PLAY_TYPES)) return { error: 'playType is invalid.' }
  if (!requiredEnum(fields.tableGameSetup, TABLE_SETUPS)) {
    return { error: 'tableGameSetup is invalid.' }
  }
  if (!requiredEnum(fields.measurement, MEASUREMENTS)) {
    return { error: 'measurement is invalid.' }
  }
  if (!requiredEnum(fields.winningMethod, WINNING_METHODS)) {
    return { error: 'winningMethod is invalid.' }
  }
  if (!requiredEnum(fields.extraBallDefault, EXTRA_BALL_RULES)) {
    return { error: 'extraBallDefault is invalid.' }
  }
  if (fields.winningMethod === 'closest' && fields.measurement !== 'score') {
    return { error: 'The closest winning method requires score measurement.' }
  }
  const settings = validateSettings(fields.settings, fields.ruleKind, true)
  if ('error' in settings) return settings
  return {
    value: {
      name,
      short_description: shortDescription,
      short_description_nl: shortDescriptionNl,
      rule_kind: fields.ruleKind,
      is_active: Number(fields.isActive),
      play_type: fields.playType,
      table_game_setup: fields.tableGameSetup,
      measurement: fields.measurement,
      winning_method: fields.winningMethod,
      extra_ball_default: fields.extraBallDefault,
      settings_json: JSON.stringify(settings.settings),
    },
  }
}

app.get('/api/game-types', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const rows = await all<GameTypeRow & { used_by_rounds: number }>(
    context.env.tournament,
    `SELECT gt.id, gt.name, gt.short_description, gt.short_description_nl, gt.rule_kind,
            gt.is_active, gt.play_type, gt.table_game_setup, gt.measurement,
            gt.winning_method, gt.extra_ball_default, gt.settings_json, gt.created_at,
            gt.updated_at,
            (SELECT COUNT(*) FROM rounds r WHERE r.game_type_id = gt.id) AS used_by_rounds
       FROM game_types gt
      ORDER BY gt.name COLLATE NOCASE, gt.id`,
  )
  return context.json({
    gameTypes: rows.map((row) => publicGameType(row, row.used_by_rounds)),
  })
})

app.post('/api/game-types', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const keys = [
    'name',
    'shortDescription',
    'shortDescriptionNl',
    'ruleKind',
    'isActive',
    'playType',
    'tableGameSetup',
    'measurement',
    'winningMethod',
    'extraBallDefault',
    'settings',
  ]
  if (!onlyKeys(parsed.body, keys)) {
    return context.json({ error: 'Game Type fields are invalid.' }, 400)
  }
  const fields = {
    name: parsed.body.name,
    shortDescription: parsed.body.shortDescription,
    shortDescriptionNl: Object.hasOwn(parsed.body, 'shortDescriptionNl')
      ? parsed.body.shortDescriptionNl
      : '',
    ruleKind: parsed.body.ruleKind,
    isActive: Object.hasOwn(parsed.body, 'isActive') ? parsed.body.isActive : true,
    playType: parsed.body.playType,
    tableGameSetup: parsed.body.tableGameSetup,
    measurement: parsed.body.measurement,
    winningMethod: parsed.body.winningMethod,
    extraBallDefault: parsed.body.extraBallDefault,
    settings: Object.hasOwn(parsed.body, 'settings')
      ? parsed.body.settings
      : isRuleKind(parsed.body.ruleKind)
        ? DEFAULT_SETTINGS[parsed.body.ruleKind]
        : null,
  }
  const validated = validateGameTypeFields(fields)
  if ('error' in validated) return context.json({ error: validated.error }, 400)
  if (await duplicateGameTypeName(context.env.tournament, validated.value.name)) {
    return context.json({ error: 'A Game Type with this name already exists.' }, 409)
  }
  const now = new Date().toISOString()
  const value = validated.value
  const inserted = await context.env.tournament
    .prepare(
      `INSERT INTO game_types
         (name, short_description, short_description_nl, rule_kind, is_active, play_type,
          table_game_setup, measurement, winning_method, extra_ball_default, settings_json,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .bind(
      value.name,
      value.short_description,
      value.short_description_nl,
      value.rule_kind,
      value.is_active,
      value.play_type,
      value.table_game_setup,
      value.measurement,
      value.winning_method,
      value.extra_ball_default,
      value.settings_json,
      now,
      now,
    )
    .first<{ id: number }>()
  if (!inserted) throw new Error('Game Type creation did not produce a row')
  const row = await getGameType(context.env.tournament, inserted.id)
  if (!row) throw new Error('Created Game Type could not be read')
  return context.json({ gameType: publicGameType(row) }, 201)
})

app.patch('/api/game-types/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const gameTypeId = pathId(context)
  if (!gameTypeId) return context.json({ error: 'Game Type id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const allowed = [
    'name',
    'shortDescription',
    'shortDescriptionNl',
    'ruleKind',
    'isActive',
    'playType',
    'tableGameSetup',
    'measurement',
    'winningMethod',
    'extraBallDefault',
    'settings',
  ]
  if (!onlyKeys(parsed.body, allowed) || Object.keys(parsed.body).length === 0) {
    return context.json({ error: 'Provide valid Game Type fields to update.' }, 400)
  }
  const current = await getGameType(context.env.tournament, gameTypeId)
  if (!current) return context.json({ error: 'Game Type does not exist.' }, 404)
  const currentSettings = parseGameTypeSettings(current)
  const ruleKind = Object.hasOwn(parsed.body, 'ruleKind')
    ? parsed.body.ruleKind
    : current.rule_kind
  if (!isRuleKind(ruleKind)) return context.json({ error: 'ruleKind is unsupported.' }, 400)
  let settings: unknown
  if (Object.hasOwn(parsed.body, 'settings')) {
    if (!isObject(parsed.body.settings)) {
      return context.json({ error: 'Settings must be a JSON object.' }, 400)
    }
    const base = ruleKind === current.rule_kind ? currentSettings : DEFAULT_SETTINGS[ruleKind]
    settings = { ...base, ...parsed.body.settings }
  } else {
    settings = ruleKind === current.rule_kind ? currentSettings : DEFAULT_SETTINGS[ruleKind]
  }
  const fields = {
    name: parsed.body.name ?? current.name,
    shortDescription: Object.hasOwn(parsed.body, 'shortDescription')
      ? parsed.body.shortDescription
      : current.short_description,
    shortDescriptionNl: Object.hasOwn(parsed.body, 'shortDescriptionNl')
      ? parsed.body.shortDescriptionNl
      : current.short_description_nl,
    ruleKind,
    isActive: Object.hasOwn(parsed.body, 'isActive')
      ? parsed.body.isActive
      : Boolean(current.is_active),
    playType: Object.hasOwn(parsed.body, 'playType')
      ? parsed.body.playType
      : current.play_type,
    tableGameSetup: Object.hasOwn(parsed.body, 'tableGameSetup')
      ? parsed.body.tableGameSetup
      : current.table_game_setup,
    measurement: Object.hasOwn(parsed.body, 'measurement')
      ? parsed.body.measurement
      : current.measurement,
    winningMethod: Object.hasOwn(parsed.body, 'winningMethod')
      ? parsed.body.winningMethod
      : current.winning_method,
    extraBallDefault: Object.hasOwn(parsed.body, 'extraBallDefault')
      ? parsed.body.extraBallDefault
      : current.extra_ball_default,
    settings,
  }
  const validated = validateGameTypeFields(fields)
  if ('error' in validated) return context.json({ error: validated.error }, 400)
  if (await duplicateGameTypeName(context.env.tournament, validated.value.name, gameTypeId)) {
    return context.json({ error: 'A Game Type with this name already exists.' }, 409)
  }
  const value = validated.value
  await run(
    context.env.tournament,
    `UPDATE game_types
        SET name = ?, short_description = ?, short_description_nl = ?, rule_kind = ?,
            is_active = ?, play_type = ?, table_game_setup = ?, measurement = ?,
            winning_method = ?, extra_ball_default = ?, settings_json = ?, updated_at = ?
      WHERE id = ?`,
    value.name,
    value.short_description,
    value.short_description_nl,
    value.rule_kind,
    value.is_active,
    value.play_type,
    value.table_game_setup,
    value.measurement,
    value.winning_method,
    value.extra_ball_default,
    value.settings_json,
    new Date().toISOString(),
    gameTypeId,
  )
  const updated = await getGameType(context.env.tournament, gameTypeId)
  if (!updated) throw new Error('Updated Game Type could not be read')
  return context.json({ gameType: publicGameType(updated) })
})

app.delete('/api/game-types/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const gameTypeId = pathId(context)
  if (!gameTypeId) return context.json({ error: 'Game Type id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to delete this Game Type.' }, 400)
  }
  const gameType = await getGameType(context.env.tournament, gameTypeId)
  if (!gameType) return context.json({ error: 'Game Type does not exist.' }, 404)
  const refs = await one<{ count: number }>(
    context.env.tournament,
    'SELECT COUNT(*) AS count FROM rounds WHERE game_type_id = ?',
    gameTypeId,
  )
  if ((refs?.count ?? 0) > 0) {
    return context.json(
      { error: 'Used by rounds — deactivate it instead.', usedByRounds: refs?.count ?? 0 },
      409,
    )
  }
  await run(context.env.tournament, 'DELETE FROM game_types WHERE id = ?', gameTypeId)
  return context.json({ deleted: true })
})

async function getRound(
  db: D1Database,
  tournamentId: number,
  roundId: number,
): Promise<RoundRow | null> {
  return one<RoundRow>(
    db,
    `SELECT id, tournament_id, round_number, game_type_id, game_type_name_snapshot,
            game_type_description_snapshot, game_type_description_nl_snapshot,
            rule_kind_snapshot, table_id, table_name_snapshot, play_type_snapshot,
            table_game_setup_snapshot, measurement_snapshot, winning_method_snapshot,
            extra_ball_rule, target_score, type_settings_snapshot_json, round_settings_json,
            notes, joker_eligible, status, created_at, updated_at
       FROM rounds WHERE tournament_id = ? AND id = ?`,
    tournamentId,
    roundId,
  )
}

function validRoundSettings(
  value: unknown,
  gameType: GameTypeRow,
): { overrides: JsonObject; effective: JsonObject } | { error: string } {
  const parsed = validateSettings(value, gameType.rule_kind, false)
  if ('error' in parsed) return parsed
  const defaults = parseGameTypeSettings(gameType)
  const effective = { ...defaults, ...parsed.settings }
  if (
    gameType.rule_kind === 'start_multiball' &&
    (typeof effective.multiball_name !== 'string' || effective.multiball_name.trim() === '')
  ) {
    return { error: 'multiball_name is required for this round.' }
  }
  if (
    gameType.rule_kind === 'start_mission' &&
    (typeof effective.mission_name !== 'string' || effective.mission_name.trim() === '')
  ) {
    return { error: 'mission_name is required for this round.' }
  }
  return { overrides: parsed.settings, effective }
}

function parseTargetScore(value: unknown): number | null | undefined {
  if (value === null) return null
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined
  }
  if (typeof value !== 'string') return undefined
  const normalized = value.replace(/[\s.,']/g, '')
  if (!/^\d+$/.test(normalized)) return undefined
  const parsed = Number(normalized)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined
}

function targetIsRequired(gameType: GameTypeRow): boolean {
  return (
    gameType.rule_kind === 'rush_to_target' ||
    gameType.rule_kind === 'closest_to_target' ||
    gameType.winning_method === 'closest'
  )
}

function publicRound(row: RoundRow, groups: Array<Record<string, unknown>>) {
  const defaults = parseSettings(row.type_settings_snapshot_json) ?? {}
  const overrides = parseSettings(row.round_settings_json) ?? {}
  return {
    id: row.id,
    roundNumber: row.round_number,
    gameTypeId: row.game_type_id,
    gameTypeName: row.game_type_name_snapshot,
    gameTypeDescription: row.game_type_description_snapshot,
    gameTypeDescriptionNl: row.game_type_description_nl_snapshot,
    ruleKind: row.rule_kind_snapshot,
    tableId: row.table_id,
    tableName: row.table_name_snapshot,
    playType: row.play_type_snapshot,
    tableGameSetup: row.table_game_setup_snapshot,
    measurement: row.measurement_snapshot,
    winningMethod: row.winning_method_snapshot,
    extraBallRule: row.extra_ball_rule,
    targetScore: row.target_score,
    typeSettings: defaults,
    roundSettings: overrides,
    effectiveSettings: { ...defaults, ...overrides },
    notes: row.notes,
    jokerEligible: Boolean(row.joker_eligible),
    status: row.status,
    groups,
  }
}

async function roundGroupsForRound(
  db: D1Database,
  tournamentId: number,
  roundId: number,
): Promise<Array<Record<string, unknown>>> {
  const rows = await all<{
    group_id: number
    group_name: string
    status: string
    order_seed: number
    playing_order_json: string
  }>(
    db,
    `SELECT rgs.group_id, g.group_name, rgs.status, rgs.order_seed, rgs.playing_order_json
       FROM round_group_status rgs
       JOIN tournament_groups g ON g.id = rgs.group_id
      WHERE rgs.tournament_id = ? AND rgs.round_id = ?
      ORDER BY g.sort_order, g.id`,
    tournamentId,
    roundId,
  )
  return rows.map((row) => {
    let playingOrder: number[] = []
    try {
      const parsed: unknown = JSON.parse(row.playing_order_json)
      if (Array.isArray(parsed) && parsed.every(validId)) playingOrder = parsed
    } catch {
      playingOrder = []
    }
    return {
      groupId: row.group_id,
      groupName: row.group_name,
      status: row.status,
      orderSeed: row.order_seed,
      playingOrder,
    }
  })
}

app.get('/api/rounds', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const rows = await all<RoundRow>(
    context.env.tournament,
    `SELECT id, tournament_id, round_number, game_type_id, game_type_name_snapshot,
            game_type_description_snapshot, game_type_description_nl_snapshot,
            rule_kind_snapshot, table_id, table_name_snapshot, play_type_snapshot,
            table_game_setup_snapshot, measurement_snapshot, winning_method_snapshot,
            extra_ball_rule, target_score, type_settings_snapshot_json, round_settings_json,
            notes, joker_eligible, status, created_at, updated_at
       FROM rounds WHERE tournament_id = ? ORDER BY round_number, id`,
    tournament.id,
  )
  return context.json({
    rounds: await Promise.all(
      rows.map(async (row) =>
        publicRound(
          row,
          await roundGroupsForRound(context.env.tournament, tournament.id, row.id),
        ),
      ),
    ),
  })
})

app.post('/api/rounds', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (
    !onlyKeys(parsed.body, [
      'gameTypeId',
      'tableId',
      'extraBallRule',
      'targetScore',
      'jokerEligible',
      'roundSettings',
      'notes',
    ])
  ) {
    return context.json({ error: 'Round fields are invalid.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const gameTypeId = parsed.body.gameTypeId
  const tableId = parsed.body.tableId
  if (!validId(gameTypeId) || !validId(tableId)) {
    return context.json({ error: 'gameTypeId and tableId must be positive integers.' }, 400)
  }
  const [gameType, table] = await Promise.all([
    getGameType(context.env.tournament, gameTypeId),
    getLibraryTable(context.env.tournament, tableId),
  ])
  if (!gameType || !gameType.is_active) {
    return context.json({ error: 'Choose an active Game Type.' }, 400)
  }
  if (!table || !table.is_active) {
    return context.json({ error: 'Choose an active Table.' }, 400)
  }
  const extraBallRule =
    parsed.body.extraBallRule === undefined
      ? gameType.extra_ball_default
      : parsed.body.extraBallRule
  if (!requiredEnum(extraBallRule, EXTRA_BALL_RULES)) {
    return context.json({ error: 'extraBallRule is invalid.' }, 400)
  }
  const targetScore =
    parsed.body.targetScore === undefined ? null : parseTargetScore(parsed.body.targetScore)
  if (targetScore === undefined) {
    return context.json({ error: 'targetScore must be a whole non-negative number.' }, 400)
  }
  if (targetIsRequired(gameType) && targetScore === null) {
    return context.json({ error: 'A target score is required for this Game Type.' }, 400)
  }
  if (!targetIsRequired(gameType) && targetScore !== null) {
    return context.json({ error: 'This Game Type does not use a target score.' }, 400)
  }
  const jokerEligible =
    parsed.body.jokerEligible === undefined ? true : parsed.body.jokerEligible
  if (typeof jokerEligible !== 'boolean') {
    return context.json({ error: 'jokerEligible must be a boolean.' }, 400)
  }
  const notes = parsed.body.notes === undefined ? '' : parsed.body.notes
  if (typeof notes !== 'string' || notes.length > 2000) {
    return context.json({ error: 'Notes must be text of at most 2000 characters.' }, 400)
  }
  const roundSettings =
    parsed.body.roundSettings === undefined ? {} : parsed.body.roundSettings
  const validatedSettings = validRoundSettings(roundSettings, gameType)
  if ('error' in validatedSettings) {
    return context.json({ error: validatedSettings.error }, 400)
  }
  const groups = await all<{ id: number }>(
    context.env.tournament,
    'SELECT id FROM tournament_groups WHERE tournament_id = ? ORDER BY sort_order, id',
    tournament.id,
  )
  const now = new Date().toISOString()
  const roundNumber = tournament.next_round_number
  const statements = [
    context.env.tournament
      .prepare(
        `INSERT INTO rounds
           (tournament_id, round_number, game_type_id, game_type_name_snapshot,
            game_type_description_snapshot, game_type_description_nl_snapshot,
            rule_kind_snapshot, table_id, table_name_snapshot, play_type_snapshot,
            table_game_setup_snapshot, measurement_snapshot, winning_method_snapshot,
            extra_ball_rule, target_score, type_settings_snapshot_json, round_settings_json,
            notes, joker_eligible, status, created_at, updated_at)
         SELECT id, next_round_number, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                'active', ?, ?
           FROM tournaments WHERE id = ? AND next_round_number = ?`,
      )
      .bind(
        gameType.id,
        gameType.name,
        gameType.short_description,
        gameType.short_description_nl,
        gameType.rule_kind,
        table.id,
        table.table_name,
        gameType.play_type,
        gameType.table_game_setup,
        gameType.measurement,
        gameType.winning_method,
        extraBallRule,
        targetScore,
        gameType.settings_json,
        JSON.stringify(validatedSettings.overrides),
        notes,
        Number(jokerEligible),
        now,
        now,
        tournament.id,
        roundNumber,
      ),
    ...groups.map((group) =>
      context.env.tournament
        .prepare(
          `INSERT INTO round_group_status
             (tournament_id, round_id, group_id, status, playing_order_json, order_seed, updated_at)
           SELECT ?, r.id, ?, 'not_started', '[]', ?, ?
             FROM rounds r
            WHERE r.tournament_id = ? AND r.round_number = ?`,
        )
        .bind(
          tournament.id,
          group.id,
          crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff,
          now,
          tournament.id,
          roundNumber,
        ),
    ),
    context.env.tournament
      .prepare(
        `UPDATE tournaments SET next_round_number = next_round_number + 1, updated_at = ?
          WHERE id = ? AND next_round_number = ?`,
      )
      .bind(now, tournament.id, roundNumber),
  ]
  const results = await batch(context.env.tournament, statements)
  if ((results[0]?.meta?.changes ?? 0) !== 1) {
    return context.json(
      { error: 'The next round number changed. Reload the tournament and retry.' },
      409,
    )
  }
  const created = await one<{ id: number }>(
    context.env.tournament,
    'SELECT id FROM rounds WHERE tournament_id = ? AND round_number = ?',
    tournament.id,
    roundNumber,
  )
  if (!created) throw new Error('Created round could not be read')
  const row = await getRound(context.env.tournament, tournament.id, created.id)
  if (!row) throw new Error('Created round could not be read')
  await runAfterResponse(context, () => afterChange(context, context.env.tournament, { reevaluateQueue: true }))
  return context.json(
    {
      round: publicRound(
        row,
        await roundGroupsForRound(context.env.tournament, tournament.id, row.id),
      ),
    },
    201,
  )
})

app.patch('/api/rounds/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const roundId = pathId(context)
  if (!roundId) return context.json({ error: 'Round id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const allowed = [
    'gameTypeId',
    'tableId',
    'extraBallRule',
    'targetScore',
    'jokerEligible',
    'roundSettings',
    'notes',
  ]
  if (!onlyKeys(parsed.body, allowed) || Object.keys(parsed.body).length === 0) {
    return context.json({ error: 'Provide valid round fields to update.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const current = await getRound(context.env.tournament, tournament.id, roundId)
  if (!current) return context.json({ error: 'Round does not belong to this tournament.' }, 404)
  const gameTypeId = Object.hasOwn(parsed.body, 'gameTypeId')
    ? parsed.body.gameTypeId
    : current.game_type_id
  if (!validId(gameTypeId)) {
    return context.json({ error: 'gameTypeId must be a positive integer.' }, 400)
  }
  const gameType = await getGameType(context.env.tournament, gameTypeId)
  if (!gameType) return context.json({ error: 'Game Type does not exist.' }, 404)
  const gameTypeChanged = gameType.id !== current.game_type_id
  if (gameTypeChanged) {
    const results = await one<{ count: number }>(
      context.env.tournament,
      'SELECT COUNT(*) AS count FROM results WHERE tournament_id = ? AND round_id = ?',
      tournament.id,
      roundId,
    )
    if ((results?.count ?? 0) > 0) {
      return context.json({ error: 'Game Type cannot change after results exist.' }, 409)
    }
    if (!gameType.is_active) {
      return context.json({ error: 'Choose an active Game Type.' }, 400)
    }
  }

  let tableId = current.table_id
  let tableName = current.table_name_snapshot
  if (Object.hasOwn(parsed.body, 'tableId')) {
    if (!validId(parsed.body.tableId)) {
      return context.json({ error: 'tableId must be a positive integer.' }, 400)
    }
    const table = await getLibraryTable(context.env.tournament, parsed.body.tableId)
    if (!table) return context.json({ error: 'Table does not exist.' }, 404)
    if (!table.is_active && table.id !== current.table_id) {
      return context.json({ error: 'Choose an active Table.' }, 400)
    }
    tableId = table.id
    tableName = table.table_name
  }

  const extraBallRule = Object.hasOwn(parsed.body, 'extraBallRule')
    ? parsed.body.extraBallRule
    : gameTypeChanged
      ? gameType.extra_ball_default
      : current.extra_ball_rule
  if (!requiredEnum(extraBallRule, EXTRA_BALL_RULES)) {
    return context.json({ error: 'extraBallRule is invalid.' }, 400)
  }
  let targetScore: number | null
  if (Object.hasOwn(parsed.body, 'targetScore')) {
    const parsedScore = parseTargetScore(parsed.body.targetScore)
    if (parsedScore === undefined) {
      return context.json({ error: 'targetScore must be a whole non-negative number or null.' }, 400)
    }
    targetScore = parsedScore
  } else {
    targetScore = gameTypeChanged ? null : current.target_score
  }
  if (targetIsRequired(gameType) && targetScore === null) {
    return context.json({ error: 'A target score is required for this Game Type.' }, 400)
  }
  if (!targetIsRequired(gameType) && targetScore !== null) {
    return context.json({ error: 'This Game Type does not use a target score.' }, 400)
  }
  const jokerEligible = Object.hasOwn(parsed.body, 'jokerEligible')
    ? parsed.body.jokerEligible
    : Boolean(current.joker_eligible)
  if (typeof jokerEligible !== 'boolean') {
    return context.json({ error: 'jokerEligible must be a boolean.' }, 400)
  }
  const notes = Object.hasOwn(parsed.body, 'notes') ? parsed.body.notes : current.notes
  if (typeof notes !== 'string' || notes.length > 2000) {
    return context.json({ error: 'Notes must be text of at most 2000 characters.' }, 400)
  }

  const currentOverrides = parseSettings(current.round_settings_json)
  if (!currentOverrides) return context.json({ error: 'Stored round settings are invalid.' }, 500)
  let overrides: unknown = gameTypeChanged ? {} : currentOverrides
  if (Object.hasOwn(parsed.body, 'roundSettings')) {
    if (!isObject(parsed.body.roundSettings)) {
      return context.json({ error: 'roundSettings must be a JSON object.' }, 400)
    }
    overrides = { ...((overrides as JsonObject) ?? {}), ...parsed.body.roundSettings }
  }
  const validatedSettings = validRoundSettings(overrides, gameType)
  if ('error' in validatedSettings) {
    return context.json({ error: validatedSettings.error }, 400)
  }
  const now = new Date().toISOString()
  const statements = [
    context.env.tournament
      .prepare(
        `UPDATE rounds
            SET game_type_id = ?, game_type_name_snapshot = ?, game_type_description_snapshot = ?,
                game_type_description_nl_snapshot = ?, rule_kind_snapshot = ?, table_id = ?,
                table_name_snapshot = ?, play_type_snapshot = ?, table_game_setup_snapshot = ?,
                measurement_snapshot = ?, winning_method_snapshot = ?, extra_ball_rule = ?,
                target_score = ?, type_settings_snapshot_json = ?, round_settings_json = ?,
                notes = ?, joker_eligible = ?, updated_at = ?
          WHERE tournament_id = ? AND id = ?`,
      )
      .bind(
        gameType.id,
        gameType.name,
        gameType.short_description,
        gameType.short_description_nl,
        gameType.rule_kind,
        tableId,
        tableName,
        gameType.play_type,
        gameType.table_game_setup,
        gameType.measurement,
        gameType.winning_method,
        extraBallRule,
        targetScore,
        gameTypeChanged ? gameType.settings_json : current.type_settings_snapshot_json,
        JSON.stringify(validatedSettings.overrides),
        notes,
        Number(jokerEligible),
        now,
        tournament.id,
        roundId,
      ),
  ]
  const changedPlayType = gameType.play_type !== current.play_type_snapshot
  if (gameTypeChanged && changedPlayType) {
    statements.push(
      context.env.tournament
        .prepare('DELETE FROM joker_allocations WHERE tournament_id = ? AND round_id = ?')
        .bind(tournament.id, roundId),
    )
  }
  await batch(context.env.tournament, statements)
  await runAfterResponse(context, () => afterChange(context, context.env.tournament, { reevaluateQueue: true }))
  const updated = await getRound(context.env.tournament, tournament.id, roundId)
  if (!updated) throw new Error('Updated round could not be read')
  return context.json({
    round: publicRound(
      updated,
      await roundGroupsForRound(context.env.tournament, tournament.id, roundId),
    ),
  })
})

async function updateRoundLifecycle(
  context: ApiContext,
  roundId: number,
  action: 'cancel' | 'restore',
): Promise<Response> {
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const round = await getRound(context.env.tournament, tournament.id, roundId)
  if (!round) return context.json({ error: 'Round does not belong to this tournament.' }, 404)
  const requiredStatus = action === 'cancel' ? 'active' : 'cancelled'
  if (round.status !== requiredStatus) {
    return context.json(
      { error: action === 'cancel' ? 'Round is already cancelled.' : 'Round is not cancelled.' },
      409,
    )
  }
  const now = new Date().toISOString()
  const statements = [
    context.env.tournament
      .prepare('UPDATE rounds SET status = ?, updated_at = ? WHERE tournament_id = ? AND id = ? AND status = ?')
      .bind(action === 'cancel' ? 'cancelled' : 'active', now, tournament.id, roundId, requiredStatus),
  ]
  if (action === 'cancel') {
    statements.push(
      context.env.tournament
        .prepare('DELETE FROM joker_allocations WHERE tournament_id = ? AND round_id = ?')
        .bind(tournament.id, roundId),
    )
  }
  const results = await batch(context.env.tournament, statements)
  if ((results[0]?.meta?.changes ?? 0) !== 1) {
    return context.json({ error: 'Round status changed. Reload and retry.' }, 409)
  }
  await runAfterResponse(context, () => afterChange(context, context.env.tournament, { reevaluateQueue: true }))
  const updated = await getRound(context.env.tournament, tournament.id, roundId)
  if (!updated) throw new Error('Updated round could not be read')
  return context.json({
    round: publicRound(
      updated,
      await roundGroupsForRound(context.env.tournament, tournament.id, roundId),
    ),
    jokersReturned: action === 'cancel',
  })
}

app.post('/api/rounds/:id/cancel', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const roundId = pathId(context)
  if (!roundId) return context.json({ error: 'Round id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to cancel this round.' }, 400)
  }
  return updateRoundLifecycle(context, roundId, 'cancel')
})

app.post('/api/rounds/:id/restore', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const roundId = pathId(context)
  if (!roundId) return context.json({ error: 'Round id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to restore this round.' }, 400)
  }
  return updateRoundLifecycle(context, roundId, 'restore')
})

app.delete('/api/rounds/:id', async (context) => {
  const denied = await requireAdmin(context)
  if (denied) return denied
  const roundId = pathId(context)
  if (!roundId) return context.json({ error: 'Round id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (
    !onlyKeys(parsed.body, ['confirm', 'confirmationText']) ||
    parsed.body.confirm !== true ||
    typeof parsed.body.confirmationText !== 'string'
  ) {
    return context.json(
      { error: 'Provide confirm: true and type the exact round confirmation text.' },
      400,
    )
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const round = await getRound(context.env.tournament, tournament.id, roundId)
  if (!round) return context.json({ error: 'Round does not belong to this tournament.' }, 404)
  if (parsed.body.confirmationText !== `ROUND ${round.round_number}`) {
    return context.json({ error: `Type ROUND ${round.round_number} to delete this round.` }, 400)
  }
  await batch(context.env.tournament, [
    context.env.tournament
      .prepare('DELETE FROM rounds WHERE tournament_id = ? AND id = ?')
      .bind(tournament.id, roundId),
  ])
  await runAfterResponse(context, () => afterChange(context, context.env.tournament, { reevaluateQueue: true }))
  return context.json({ deleted: true, roundNumber: round.round_number })
})

export default app
