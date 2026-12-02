import { Hono, type Context } from 'hono'
import {
  ACHIEVEMENT_DEFINITIONS,
  type AchievementPlayerAction,
} from '../shared/achievements'
import type { ApiVariables, D1Database, Env } from './types'
import {
  getFailureTimeMs,
  jokerParticipantIds,
  resolveFailureTimes,
  resolveStoredFailureTime,
  validateScoreEntries,
  type ScoreEntryInput,
} from './gameplayRules'
import {
  commentsHavePlayerId,
  readPlayerAchievements,
  recordPlayerAction,
  recomputeAndPersistAchievements,
} from './achievements'

type AppEnv = { Bindings: Env; Variables: ApiVariables }
type ApiContext = Context<AppEnv>
type JsonObject = Record<string, unknown>

interface TournamentRow {
  id: number
  status: 'draft' | 'published'
  joker_allocation_open: number
  max_jokers_per_player: number
  comments_enabled: number
}

interface RoundGroupRow {
  round_id: number
  group_id: number
  play_type_snapshot: 'single' | 'duo'
  measurement_snapshot: 'score' | 'time'
  winning_method_snapshot: 'highest' | 'lowest' | 'closest'
  target_score: number | null
  joker_eligible: number
  round_status: 'active' | 'cancelled'
  group_status: 'not_started' | 'in_progress' | 'confirmed' | 'cancelled'
  type_settings_snapshot_json: string
  round_settings_json: string
  failure_time_ms: number | null
}

interface ResultRow {
  id: number
  result_kind: 'player' | 'team'
  player_id: number | null
  team_id: number | null
  raw_score: number | null
  raw_time_ms: number | null
  is_failure: number
  notes: string | null
  entered_at: string
  updated_at: string | null
}

interface ParticipantRow {
  participant_id: number
  team_id: number
  player_id: number
}

const app = new Hono<AppEnv>()
const encoder = new TextEncoder()
const MAX_BODY_BYTES = 16 * 1024

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function onlyKeys(body: JsonObject, keys: readonly string[]): boolean {
  return Object.keys(body).every((key) => keys.includes(key))
}

async function readJson(context: ApiContext): Promise<{ body: JsonObject } | { response: Response }> {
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

function pathId(value: string | undefined): number | null {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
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

async function requireTournament(context: ApiContext): Promise<TournamentRow | Response> {
  const tournament = await one<TournamentRow>(
    context.env.tournament,
    `SELECT id, status, joker_allocation_open, max_jokers_per_player, comments_enabled
       FROM tournaments WHERE singleton_key = 'active' LIMIT 1`,
  )
  return tournament ?? context.json({ error: 'No tournament exists.' }, 404)
}

function isResponse(value: TournamentRow | Response): value is Response {
  return value instanceof Response
}

function requireAdmin(context: ApiContext): Response | null {
  return context.get('adminAuthenticated')
    ? null
    : context.json({ error: 'Admin authentication is required.' }, 403)
}

async function getRoundGroup(
  db: D1Database,
  tournamentId: number,
  roundId: number,
  groupId: number,
): Promise<RoundGroupRow | null> {
  const row = await one<Omit<RoundGroupRow, 'failure_time_ms'>>(
    db,
    `SELECT r.id AS round_id, rgs.group_id, r.play_type_snapshot, r.measurement_snapshot,
            r.winning_method_snapshot, r.target_score, r.joker_eligible,
            r.status AS round_status, rgs.status AS group_status,
            r.type_settings_snapshot_json, r.round_settings_json
       FROM rounds r
       JOIN round_group_status rgs ON rgs.round_id = r.id AND rgs.tournament_id = r.tournament_id
       JOIN tournament_groups g ON g.id = rgs.group_id AND g.tournament_id = rgs.tournament_id
      WHERE r.tournament_id = ? AND r.id = ? AND rgs.group_id = ?`,
    tournamentId,
    roundId,
    groupId,
  )
  return row
    ? {
        ...row,
        failure_time_ms: getFailureTimeMs(
          row.type_settings_snapshot_json,
          row.round_settings_json,
        ),
      }
    : null
}

async function participantsForGroup(
  db: D1Database,
  tournamentId: number,
  groupId: number,
  playType: 'single' | 'duo',
): Promise<{ ids: Set<number>; rows: ParticipantRow[]; invalidTeamCount: number }> {
  if (playType === 'single') {
    const rows = await all<ParticipantRow>(
      db,
      `SELECT tm.player_id AS participant_id, tm.team_id, tm.player_id
         FROM group_teams gt
         JOIN teams t ON t.id = gt.team_id AND t.tournament_id = gt.tournament_id
         JOIN team_members tm ON tm.team_id = t.id AND tm.tournament_id = gt.tournament_id
        WHERE gt.tournament_id = ? AND gt.group_id = ? AND t.is_dummy = 0
        ORDER BY tm.player_id`,
      tournamentId,
      groupId,
    )
    return { ids: new Set(rows.map((row) => row.participant_id)), rows, invalidTeamCount: 0 }
  }

  const invalid = await one<{ count: number }>(
    db,
    `SELECT COUNT(*) AS count
       FROM group_teams gt JOIN teams t ON t.id = gt.team_id
      WHERE gt.tournament_id = ? AND gt.group_id = ? AND t.is_dummy = 0
        AND (SELECT COUNT(*) FROM team_members tm WHERE tm.team_id = t.id) != 2`,
    tournamentId,
    groupId,
  )
  const rows = await all<ParticipantRow>(
    db,
    `SELECT t.id AS participant_id, t.id AS team_id, MIN(tm.player_id) AS player_id
       FROM group_teams gt
       JOIN teams t ON t.id = gt.team_id AND t.tournament_id = gt.tournament_id
       JOIN team_members tm ON tm.team_id = t.id AND tm.tournament_id = gt.tournament_id
      WHERE gt.tournament_id = ? AND gt.group_id = ? AND t.is_dummy = 0
      GROUP BY t.id
     HAVING COUNT(tm.player_id) = 2
      ORDER BY t.id`,
    tournamentId,
    groupId,
  )
  return {
    ids: new Set(rows.map((row) => row.participant_id)),
    rows,
    invalidTeamCount: invalid?.count ?? 0,
  }
}

function publicResult(row: ResultRow, failureTimeMs: number | null = null) {
  return {
    resultKind: row.result_kind,
    playerId: row.player_id,
    teamId: row.team_id,
    rawScore: row.raw_score,
    rawTimeMs: resolveStoredFailureTime(
      Boolean(row.is_failure),
      row.raw_time_ms,
      failureTimeMs,
    ),
    isFailure: Boolean(row.is_failure),
    notes: row.notes,
    enteredAt: row.entered_at,
    updatedAt: row.updated_at,
  }
}

async function getResults(
  db: D1Database,
  tournamentId: number,
  roundId: number,
  groupId: number,
): Promise<ResultRow[]> {
  return all<ResultRow>(
    db,
    `SELECT id, result_kind, player_id, team_id, raw_score, raw_time_ms,
            is_failure, notes, entered_at, updated_at
       FROM results
      WHERE tournament_id = ? AND round_id = ? AND group_id = ?
      ORDER BY result_kind, player_id, team_id`,
    tournamentId,
    roundId,
    groupId,
  )
}

function rowsAsInput(rows: ResultRow[]): unknown[] {
  return rows.map((row) => ({
    playerId: row.player_id,
    teamId: row.team_id,
    rawScore: row.raw_score,
    rawTimeMs: row.raw_time_ms,
    isFailure: Boolean(row.is_failure),
    notes: row.notes,
  }))
}

function insertResult(
  db: D1Database,
  tournamentId: number,
  roundId: number,
  groupId: number,
  entry: ScoreEntryInput,
  now: string,
  allowedStatus: 'not_started,in_progress' | 'confirmed' = 'not_started,in_progress',
): ReturnType<D1Database['prepare']> {
  return db.prepare(
    `INSERT INTO results
       (tournament_id, round_id, group_id, team_id, player_id, result_kind,
        raw_score, raw_time_ms, is_failure, notes, entered_at, updated_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM round_group_status rgs JOIN rounds r ON r.id = rgs.round_id
         WHERE rgs.tournament_id = ? AND rgs.round_id = ? AND rgs.group_id = ?
           AND rgs.status IN (${allowedStatus === 'confirmed' ? "'confirmed'" : "'not_started','in_progress'"})
           AND r.status = 'active'
      )`,
  ).bind(
    tournamentId,
    roundId,
    groupId,
    entry.teamId,
    entry.playerId,
    entry.playerId === null ? 'team' : 'player',
    entry.rawScore,
    entry.rawTimeMs,
    Number(entry.isFailure),
    entry.notes,
    now,
    now,
    tournamentId,
    roundId,
    groupId,
  )
}

app.get('/api/rounds/:roundId/groups/:groupId/scores', async (context) => {
  const roundId = pathId(context.req.param('roundId'))
  const groupId = pathId(context.req.param('groupId'))
  if (!roundId || !groupId) {
    return context.json({ error: 'roundId and groupId must be positive integers.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const roundGroup = await getRoundGroup(context.env.tournament, tournament.id, roundId, groupId)
  if (!roundGroup) return context.json({ error: 'Round or group does not belong to this tournament.' }, 404)
  const rows = await getResults(context.env.tournament, tournament.id, roundId, groupId)
  return context.json({
    roundId,
    groupId,
    status: roundGroup.group_status,
    results: rows.map((row) => publicResult(row, roundGroup.failure_time_ms)),
  })
})

app.put('/api/rounds/:roundId/groups/:groupId/scores', async (context) => {
  const roundId = pathId(context.req.param('roundId'))
  const groupId = pathId(context.req.param('groupId'))
  if (!roundId || !groupId) {
    return context.json({ error: 'roundId and groupId must be positive integers.' }, 400)
  }
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['results']) || !Array.isArray(parsed.body.results)) {
    return context.json({ error: 'Provide only a results array.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const roundGroup = await getRoundGroup(context.env.tournament, tournament.id, roundId, groupId)
  if (!roundGroup) return context.json({ error: 'Round or group does not belong to this tournament.' }, 404)
  if (roundGroup.round_status !== 'active' || roundGroup.group_status === 'cancelled') {
    return context.json({ error: 'Scores cannot be changed for a cancelled round or group.' }, 409)
  }
  if (roundGroup.group_status === 'confirmed') {
    return context.json({ error: 'Confirmed results require an admin correction.' }, 409)
  }
  const participants = await participantsForGroup(
    context.env.tournament,
    tournament.id,
    groupId,
    roundGroup.play_type_snapshot,
  )
  if (participants.invalidTeamCount > 0) {
    return context.json({ error: 'Every Duo team in this group must have exactly two players.' }, 409)
  }
  const validated = validateScoreEntries(
    parsed.body.results,
    roundGroup.play_type_snapshot,
    roundGroup.measurement_snapshot,
    participants.ids,
    false,
  )
  if ('error' in validated) return context.json({ error: validated.error }, 400)
  const resolved = resolveFailureTimes(validated.entries, roundGroup.failure_time_ms)
  if ('error' in resolved) return context.json({ error: resolved.error }, 400)

  const db = context.env.tournament
  const now = new Date().toISOString()
  const statements = [
    db.prepare(
      `DELETE FROM results
        WHERE tournament_id = ? AND round_id = ? AND group_id = ?
          AND EXISTS (
            SELECT 1 FROM round_group_status rgs JOIN rounds r ON r.id = rgs.round_id
             WHERE rgs.tournament_id = ? AND rgs.round_id = ? AND rgs.group_id = ?
               AND rgs.status IN ('not_started','in_progress') AND r.status = 'active'
          )`,
    ).bind(tournament.id, roundId, groupId, tournament.id, roundId, groupId),
    ...resolved.entries.map((entry) => insertResult(db, tournament.id, roundId, groupId, entry, now)),
    db.prepare(
      `UPDATE round_group_status
          SET status = ?, updated_at = ?
        WHERE tournament_id = ? AND round_id = ? AND group_id = ?
          AND status IN ('not_started','in_progress')
          AND EXISTS (SELECT 1 FROM rounds WHERE tournament_id = ? AND id = ? AND status = 'active')`,
    ).bind(
      validated.entries.length === 0 ? 'not_started' : 'in_progress',
      now,
      tournament.id,
      roundId,
      groupId,
      tournament.id,
      roundId,
    ),
  ]
  const results = await db.batch(statements)
  if (results.some((result) => !result.success)) throw new Error('Unable to save score draft')
  if ((results.at(-1)?.meta?.changes ?? 0) !== 1) {
    return context.json({ error: 'Group status changed. Reload and retry.' }, 409)
  }
  const rows = await getResults(db, tournament.id, roundId, groupId)
  return context.json({
    roundId,
    groupId,
    status: validated.entries.length === 0 ? 'not_started' : 'in_progress',
    results: rows.map((row) => publicResult(row, roundGroup.failure_time_ms)),
  })
})

app.post('/api/rounds/:roundId/groups/:groupId/confirm', async (context) => {
  const roundId = pathId(context.req.param('roundId'))
  const groupId = pathId(context.req.param('groupId'))
  if (!roundId || !groupId) {
    return context.json({ error: 'roundId and groupId must be positive integers.' }, 400)
  }
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return context.json({ error: 'Set confirm to true to confirm this group.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const db = context.env.tournament
  const roundGroup = await getRoundGroup(db, tournament.id, roundId, groupId)
  if (!roundGroup) return context.json({ error: 'Round or group does not belong to this tournament.' }, 404)
  if (roundGroup.round_status !== 'active' || roundGroup.group_status === 'cancelled') {
    return context.json({ error: 'A cancelled round or group cannot be confirmed.' }, 409)
  }
  if (roundGroup.group_status === 'confirmed') {
    return context.json({ error: 'This group is already confirmed.' }, 409)
  }
  const participants = await participantsForGroup(
    db,
    tournament.id,
    groupId,
    roundGroup.play_type_snapshot,
  )
  if (participants.ids.size === 0 || participants.invalidTeamCount > 0) {
    return context.json({ error: 'This group has no valid participants to confirm.' }, 409)
  }
  const rows = await getResults(db, tournament.id, roundId, groupId)
  const validated = validateScoreEntries(
    rowsAsInput(rows),
    roundGroup.play_type_snapshot,
    roundGroup.measurement_snapshot,
    participants.ids,
    true,
  )
  if ('error' in validated) return context.json({ error: validated.error }, 400)
  const resolved = resolveFailureTimes(validated.entries, roundGroup.failure_time_ms)
  if ('error' in resolved) return context.json({ error: resolved.error }, 400)

  const now = new Date().toISOString()
  const statements = [
    db.prepare(
      `INSERT INTO group_confirmations (tournament_id, round_id, group_id, confirmed_at)
       SELECT ?, ?, ?, ?
        WHERE EXISTS (
          SELECT 1 FROM round_group_status rgs
          JOIN rounds r ON r.id = rgs.round_id AND r.tournament_id = rgs.tournament_id
          JOIN tournament_groups g ON g.id = rgs.group_id AND g.tournament_id = rgs.tournament_id
           WHERE rgs.tournament_id = ? AND rgs.round_id = ? AND rgs.group_id = ?
             AND rgs.status IN ('not_started','in_progress') AND r.status = 'active'
        )`,
    ).bind(tournament.id, roundId, groupId, now, tournament.id, roundId, groupId),
    db.prepare(
      `UPDATE round_group_status
          SET status = 'confirmed', confirmed_at = ?, updated_at = ?
        WHERE tournament_id = ? AND round_id = ? AND group_id = ?
          AND status IN ('not_started','in_progress')
          AND EXISTS (SELECT 1 FROM rounds WHERE tournament_id = ? AND id = ? AND status = 'active')`,
    ).bind(now, now, tournament.id, roundId, groupId, tournament.id, roundId),
  ]
  const results = await db.batch(statements)
  if (results.some((result) => !result.success)) throw new Error('Unable to confirm group results')
  if ((results[1]?.meta?.changes ?? 0) !== 1) {
    return context.json({ error: 'Group status changed. Reload and retry.' }, 409)
  }
  await recomputeAndPersistAchievements(db, tournament.id)
  return context.json({
    roundId,
    groupId,
    status: 'confirmed',
    confirmedAt: now,
    results: rows.map((row) => publicResult(row, roundGroup.failure_time_ms)),
  })
})

app.post('/api/rounds/:roundId/groups/:groupId/corrections', async (context) => {
  const denied = requireAdmin(context)
  if (denied) return denied
  const roundId = pathId(context.req.param('roundId'))
  const groupId = pathId(context.req.param('groupId'))
  if (!roundId || !groupId) {
    return context.json({ error: 'roundId and groupId must be positive integers.' }, 400)
  }
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (
    !onlyKeys(parsed.body, ['description', 'results']) ||
    typeof parsed.body.description !== 'string' ||
    parsed.body.description.trim().length === 0 ||
    parsed.body.description.trim().length > 500 ||
    !Array.isArray(parsed.body.results)
  ) {
    return context.json({ error: 'Provide a description (1–500 characters) and a results array.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const db = context.env.tournament
  const roundGroup = await getRoundGroup(db, tournament.id, roundId, groupId)
  if (!roundGroup) return context.json({ error: 'Round or group does not belong to this tournament.' }, 404)
  if (roundGroup.round_status !== 'active' || roundGroup.group_status !== 'confirmed') {
    return context.json({ error: 'Only confirmed groups in active rounds can be corrected.' }, 409)
  }
  const participants = await participantsForGroup(
    db,
    tournament.id,
    groupId,
    roundGroup.play_type_snapshot,
  )
  if (participants.invalidTeamCount > 0 || participants.ids.size === 0) {
    return context.json({ error: 'This group has no valid participants to correct.' }, 409)
  }
  const validated = validateScoreEntries(
    parsed.body.results,
    roundGroup.play_type_snapshot,
    roundGroup.measurement_snapshot,
    participants.ids,
    true,
  )
  if ('error' in validated) return context.json({ error: validated.error }, 400)
  const resolved = resolveFailureTimes(validated.entries, roundGroup.failure_time_ms)
  if ('error' in resolved) return context.json({ error: resolved.error }, 400)
  const before = await getResults(db, tournament.id, roundId, groupId)
  const beforeJson = JSON.stringify(before.map((row) => publicResult(row, roundGroup.failure_time_ms)))
  const afterJson = JSON.stringify(resolved.entries.map((entry) => ({
    resultKind: entry.playerId === null ? 'team' : 'player',
    playerId: entry.playerId,
    teamId: entry.teamId,
    rawScore: entry.rawScore,
    rawTimeMs: entry.rawTimeMs,
    isFailure: entry.isFailure,
    notes: entry.notes,
  })))
  const now = new Date().toISOString()
  const statements = [
    db.prepare(
      `INSERT INTO score_corrections
         (tournament_id, round_id, group_id, description, before_json, after_json, corrected_at)
       SELECT ?, ?, ?, ?, ?, ?, ?
        WHERE EXISTS (
          SELECT 1 FROM round_group_status rgs
          JOIN rounds r ON r.id = rgs.round_id AND r.tournament_id = rgs.tournament_id
          JOIN tournament_groups g ON g.id = rgs.group_id AND g.tournament_id = rgs.tournament_id
           WHERE rgs.tournament_id = ? AND rgs.round_id = ? AND rgs.group_id = ?
             AND rgs.status = 'confirmed' AND r.status = 'active'
        )`,
    ).bind(
      tournament.id,
      roundId,
      groupId,
      parsed.body.description.trim(),
      beforeJson,
      afterJson,
      now,
      tournament.id,
      roundId,
      groupId,
    ),
    db.prepare(
      `DELETE FROM results WHERE tournament_id = ? AND round_id = ? AND group_id = ?
        AND EXISTS (
          SELECT 1 FROM round_group_status rgs
          JOIN rounds r ON r.id = rgs.round_id AND r.tournament_id = rgs.tournament_id
          JOIN tournament_groups g ON g.id = rgs.group_id AND g.tournament_id = rgs.tournament_id
           WHERE rgs.tournament_id = ? AND rgs.round_id = ? AND rgs.group_id = ?
             AND rgs.status = 'confirmed' AND r.status = 'active'
        )`,
    ).bind(tournament.id, roundId, groupId, tournament.id, roundId, groupId),
    ...resolved.entries.map((entry) =>
      insertResult(db, tournament.id, roundId, groupId, entry, now, 'confirmed')
    ),
  ]
  const batchResults = await db.batch(statements)
  if (batchResults.some((result) => !result.success)) throw new Error('Unable to correct group results')
  if ((batchResults[0]?.meta?.changes ?? 0) !== 1) {
    return context.json({ error: 'Group status changed. Reload and retry.' }, 409)
  }
  await recomputeAndPersistAchievements(db, tournament.id)
  const correction = await one<{ id: number }>(
    db,
    `SELECT id FROM score_corrections
      WHERE tournament_id = ? AND round_id = ? AND group_id = ? AND corrected_at = ?
      ORDER BY id DESC LIMIT 1`,
    tournament.id,
    roundId,
    groupId,
    now,
  )
  const rows = await getResults(db, tournament.id, roundId, groupId)
  return context.json({
    correctionId: correction?.id ?? null,
    roundId,
    groupId,
    status: 'confirmed',
    results: rows.map((row) => publicResult(row, roundGroup.failure_time_ms)),
  })
})

async function getJokers(db: D1Database, tournamentId: number) {
  const rows = await all<{
    round_id: number
    player_id: number
    team_id: number | null
    assigned_at: string
  }>(
    db,
    `SELECT round_id, player_id, team_id, assigned_at FROM joker_allocations
      WHERE tournament_id = ? ORDER BY round_id, team_id, player_id`,
    tournamentId,
  )
  return rows.map((row) => ({
    roundId: row.round_id,
    playerId: row.player_id,
    teamId: row.team_id,
    assignedAt: row.assigned_at,
  }))
}

app.get('/api/jokers', async (context) => {
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  return context.json({
    jokerAllocationOpen: Boolean(tournament.joker_allocation_open),
    maxJokersPerPlayer: tournament.max_jokers_per_player,
    allocations: await getJokers(context.env.tournament, tournament.id),
  })
})

app.post('/api/jokers', async (context) => {
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (
    !onlyKeys(parsed.body, ['roundId', 'playerId']) ||
    !Number.isSafeInteger(parsed.body.roundId) ||
    Number(parsed.body.roundId) <= 0 ||
    !Number.isSafeInteger(parsed.body.playerId) ||
    Number(parsed.body.playerId) <= 0
  ) {
    return context.json({ error: 'roundId and playerId must be positive integers.' }, 400)
  }
  const roundId = Number(parsed.body.roundId)
  const playerId = Number(parsed.body.playerId)
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  if (tournament.status !== 'published' || !tournament.joker_allocation_open) {
    return context.json({ error: 'Joker allocation is closed.' }, 409)
  }
  const db = context.env.tournament
  const round = await one<{
    id: number
    play_type_snapshot: 'single' | 'duo'
    joker_eligible: number
    status: 'active' | 'cancelled'
  }>(
    db,
    `SELECT id, play_type_snapshot, joker_eligible, status FROM rounds
      WHERE tournament_id = ? AND id = ?`,
    tournament.id,
    roundId,
  )
  if (!round) return context.json({ error: 'Round does not belong to this tournament.' }, 404)
  if (round.status !== 'active' || !round.joker_eligible) {
    return context.json({ error: 'This round is not eligible for Joker allocation.' }, 409)
  }

  const memberRows = await all<{ team_id: number; player_id: number }>(
    db,
    `SELECT tm.team_id, tm.player_id
       FROM team_members tm
       JOIN teams t ON t.id = tm.team_id AND t.tournament_id = tm.tournament_id
       JOIN group_teams gt ON gt.team_id = t.id AND gt.tournament_id = tm.tournament_id
       JOIN round_group_status rgs ON rgs.tournament_id = gt.tournament_id AND rgs.group_id = gt.group_id
      WHERE tm.tournament_id = ? AND tm.player_id = ? AND rgs.round_id = ?
        AND rgs.status = 'not_started' AND t.is_dummy = 0
        AND NOT EXISTS (
          SELECT 1 FROM results res
           WHERE res.tournament_id = tm.tournament_id AND res.round_id = rgs.round_id
             AND res.group_id = gt.group_id
        )
      ORDER BY tm.team_id`,
    tournament.id,
    playerId,
    roundId,
  )
  if (memberRows.length === 0) {
    return context.json({ error: 'Player is not eligible in an unstarted group for this round.' }, 400)
  }
  const selectedTeamId = memberRows[0].team_id
  const teamMemberIds = await all<{ player_id: number }>(
    db,
    `SELECT player_id FROM team_members WHERE tournament_id = ? AND team_id = ? ORDER BY player_id`,
    tournament.id,
    selectedTeamId,
  )
  const participants = jokerParticipantIds(
    round.play_type_snapshot,
    playerId,
    teamMemberIds.map((row) => row.player_id),
  )
  if (!participants || memberRows.some((row) => row.team_id !== selectedTeamId)) {
    return context.json({ error: 'Player is not on one eligible team for this round.' }, 400)
  }
  const existing = await all<{ player_id: number; team_id: number | null }>(
    db,
    'SELECT player_id, team_id FROM joker_allocations WHERE tournament_id = ? AND round_id = ? AND (player_id IN (?, ?) OR team_id = ?)',
    tournament.id,
    roundId,
    participants[0],
    participants[1] ?? participants[0],
    selectedTeamId,
  )
  if (existing.length > 0) return context.json({ error: 'A Joker is already allocated for this participant.' }, 409)
  const counts = await all<{ player_id: number; count: number }>(
    db,
    `SELECT player_id, COUNT(*) AS count FROM joker_allocations
      WHERE tournament_id = ? AND player_id IN (${participants.map(() => '?').join(',')})
      GROUP BY player_id`,
    tournament.id,
    ...participants,
  )
  if (participants.some((id) =>
    (counts.find((row) => row.player_id === id)?.count ?? 0) >= tournament.max_jokers_per_player
  )) {
    return context.json({ error: 'A player has reached the maximum number of Jokers.' }, 409)
  }

  const now = new Date().toISOString()
  let statement: ReturnType<D1Database['prepare']>
  if (round.play_type_snapshot === 'single') {
    statement = db.prepare(
      `INSERT INTO joker_allocations (tournament_id, round_id, player_id, team_id, assigned_at)
       SELECT t.id, ?, tm.player_id, NULL, ?
         FROM tournaments t JOIN team_members tm ON tm.tournament_id = t.id
         JOIN teams team ON team.id = tm.team_id AND team.tournament_id = t.id
         JOIN group_teams gt ON gt.tournament_id = t.id AND gt.team_id = team.id
         JOIN round_group_status rgs ON rgs.tournament_id = t.id AND rgs.group_id = gt.group_id
        WHERE t.id = ? AND t.status = 'published' AND t.joker_allocation_open = 1
          AND tm.player_id = ? AND team.is_dummy = 0
          AND rgs.round_id = ? AND rgs.status = 'not_started'
          AND EXISTS (SELECT 1 FROM rounds r WHERE r.tournament_id = t.id AND r.id = ?
                       AND r.status = 'active' AND r.joker_eligible = 1)
          AND NOT EXISTS (SELECT 1 FROM results res WHERE res.tournament_id = t.id
                           AND res.round_id = rgs.round_id AND res.group_id = gt.group_id)
          AND NOT EXISTS (SELECT 1 FROM joker_allocations j WHERE j.round_id = rgs.round_id
                           AND j.player_id = tm.player_id)
          AND (SELECT COUNT(*) FROM joker_allocations j
                WHERE j.tournament_id = t.id AND j.player_id = tm.player_id) < t.max_jokers_per_player`,
    ).bind(roundId, now, tournament.id, playerId, roundId, roundId)
  } else {
    statement = db.prepare(
      `INSERT INTO joker_allocations (tournament_id, round_id, player_id, team_id, assigned_at)
       SELECT t.id, ?, tm.player_id, team.id, ?
         FROM tournaments t
         JOIN teams team ON team.tournament_id = t.id AND team.id = ?
         JOIN team_members tm ON tm.tournament_id = t.id AND tm.team_id = team.id
        WHERE t.id = ? AND t.status = 'published' AND t.joker_allocation_open = 1
          AND team.is_dummy = 0
          AND (SELECT COUNT(*) FROM team_members m WHERE m.tournament_id = t.id AND m.team_id = team.id) = 2
          AND EXISTS (
            SELECT 1 FROM group_teams gt
            JOIN round_group_status rgs ON rgs.tournament_id = gt.tournament_id AND rgs.group_id = gt.group_id
            JOIN rounds r ON r.tournament_id = rgs.tournament_id AND r.id = rgs.round_id
            WHERE gt.tournament_id = t.id AND gt.team_id = team.id AND r.id = ?
              AND r.status = 'active' AND r.joker_eligible = 1 AND rgs.status = 'not_started'
              AND NOT EXISTS (SELECT 1 FROM results res WHERE res.tournament_id = t.id
                               AND res.round_id = rgs.round_id AND res.group_id = rgs.group_id)
          )
          AND NOT EXISTS (SELECT 1 FROM joker_allocations j WHERE j.round_id = ? AND j.team_id = team.id)
          AND NOT EXISTS (
            SELECT 1 FROM team_members m
             WHERE m.tournament_id = t.id AND m.team_id = team.id
               AND (SELECT COUNT(*) FROM joker_allocations j
                     WHERE j.tournament_id = t.id AND j.player_id = m.player_id) >= t.max_jokers_per_player
          )`,
    ).bind(roundId, now, selectedTeamId, tournament.id, roundId, roundId)
  }
  const inserted = await statement.run()
  const expectedChanges = participants.length
  if (!inserted.success) throw new Error('Unable to allocate Joker')
  if ((inserted.meta?.changes ?? 0) !== expectedChanges) {
    return context.json({ error: 'Joker eligibility or player limits changed. Reload and retry.' }, 409)
  }
  await recomputeAndPersistAchievements(db, tournament.id)
  return context.json({
    allocation: {
      roundId,
      playerIds: participants,
      teamId: round.play_type_snapshot === 'duo' ? selectedTeamId : null,
      assignedAt: now,
    },
    allocations: await getJokers(db, tournament.id),
  }, 201)
})

app.delete('/api/jokers/:roundId/:playerId', async (context) => {
  const roundId = pathId(context.req.param('roundId'))
  const playerId = pathId(context.req.param('playerId'))
  if (!roundId || !playerId) {
    return context.json({ error: 'roundId and playerId must be positive integers.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const db = context.env.tournament
  const allocation = await one<{ team_id: number | null }>(
    db,
    'SELECT team_id FROM joker_allocations WHERE tournament_id = ? AND round_id = ? AND player_id = ?',
    tournament.id,
    roundId,
    playerId,
  )
  if (!allocation) return context.json({ error: 'Joker allocation does not exist.' }, 404)
  const deletion = allocation.team_id === null
    ? db.prepare('DELETE FROM joker_allocations WHERE tournament_id = ? AND round_id = ? AND player_id = ?')
      .bind(tournament.id, roundId, playerId)
    : db.prepare('DELETE FROM joker_allocations WHERE tournament_id = ? AND round_id = ? AND team_id = ?')
      .bind(tournament.id, roundId, allocation.team_id)
  const deleted = await deletion.run()
  if (!deleted.success) throw new Error('Unable to clear Joker allocation')
  await recomputeAndPersistAchievements(context.env.tournament, tournament.id)
  return context.json({
    cleared: true,
    roundId,
    playerId,
    allocations: await getJokers(db, tournament.id),
  })
})

app.get('/api/comments', async (context) => {
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  if (!tournament.comments_enabled) return context.json({ commentsEnabled: false, comments: [] })
  const comments = await all<{ id: number; body: string; created_at: string }>(
    context.env.tournament,
    `SELECT id, body, created_at FROM comments
      WHERE tournament_id = ? ORDER BY created_at DESC, id DESC LIMIT 200`,
    tournament.id,
  )
  return context.json({
    commentsEnabled: true,
    comments: comments.map((comment) => ({
      id: comment.id,
      body: comment.body,
      createdAt: comment.created_at,
    })),
  })
})

app.post('/api/comments', async (context) => {
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['body', 'playerId']) || typeof parsed.body.body !== 'string') {
    return context.json({ error: 'Provide a body string and optional playerId.' }, 400)
  }
  const playerId = parsed.body.playerId === undefined ? null : parsed.body.playerId
  if (playerId !== null && (
    typeof playerId !== 'number' || !Number.isSafeInteger(playerId) || playerId <= 0
  )) {
    return context.json({ error: 'playerId must be a positive integer when provided.' }, 400)
  }
  const body = parsed.body.body.trim()
  if (body.length === 0 || body.length > 255) {
    return context.json({ error: 'Comment body must be 1–255 characters.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  if (!tournament.comments_enabled) return context.json({ error: 'Comments are disabled.' }, 403)
  if (playerId !== null) {
    const player = await one<{ id: number }>(
      context.env.tournament,
      'SELECT id FROM players WHERE tournament_id = ? AND id = ?',
      tournament.id,
      playerId,
    )
    if (!player) return context.json({ error: 'playerId does not belong to this tournament.' }, 400)
  }
  const address = context.req.header('cf-connecting-ip') ??
    context.req.header('x-forwarded-for')?.split(',')[0].trim() ??
    'unknown'
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(address))
  const clientHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const now = new Date()
  const cutoff = new Date(now.getTime() - 10 * 60 * 1000).toISOString()
  const createdAt = now.toISOString()
  const db = context.env.tournament
  const storesPlayerId = await commentsHavePlayerId(db)
  const commentStatement = storesPlayerId
    ? db.prepare(
        `INSERT INTO comments (tournament_id, body, client_hash, created_at, player_id)
         SELECT ?, ?, ?, ?, ?
          WHERE (SELECT COUNT(*) FROM comments WHERE client_hash = ? AND created_at >= ?) < 5
         RETURNING id`,
      ).bind(tournament.id, body, clientHash, createdAt, playerId, clientHash, cutoff)
    : db.prepare(
        `INSERT INTO comments (tournament_id, body, client_hash, created_at)
         SELECT ?, ?, ?, ?
          WHERE (SELECT COUNT(*) FROM comments WHERE client_hash = ? AND created_at >= ?) < 5
         RETURNING id`,
      ).bind(tournament.id, body, clientHash, createdAt, clientHash, cutoff)
  const comment = await commentStatement.first<{ id: number }>()
  if (!comment) {
    return context.json({ error: 'Comment posting limit reached. Try again later.' }, 429)
  }
  await recomputeAndPersistAchievements(
    db,
    tournament.id,
    createdAt,
    playerId === null ? [] : [playerId],
  )
  return context.json({
    comment: { id: comment?.id ?? null, body, createdAt },
  }, 201)
})

const PLAYER_ACTIONS: readonly AchievementPlayerAction[] = ['claimed', 'theme', 'viewed']

app.post('/api/players/:playerId/actions', async (context) => {
  const playerId = pathId(context.req.param('playerId'))
  if (!playerId) return context.json({ error: 'Player id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (
    !onlyKeys(parsed.body, ['action']) ||
    typeof parsed.body.action !== 'string' ||
    !PLAYER_ACTIONS.includes(parsed.body.action as AchievementPlayerAction)
  ) {
    return context.json({ error: 'action must be claimed, theme, or viewed.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  if (tournament.status !== 'published') {
    return context.json({ error: 'Player actions are available after publishing.' }, 409)
  }
  const db = context.env.tournament
  const player = await one<{ id: number }>(
    db,
    'SELECT id FROM players WHERE tournament_id = ? AND id = ?',
    tournament.id,
    playerId,
  )
  if (!player) return context.json({ error: 'Player does not belong to this tournament.' }, 404)
  const action = parsed.body.action as AchievementPlayerAction
  const recorded = await recordPlayerAction(db, tournament.id, playerId, action)
  await recomputeAndPersistAchievements(db, tournament.id)
  return context.json({ playerId, action, recorded })
})

app.get('/api/players/:playerId/achievements', async (context) => {
  const playerId = pathId(context.req.param('playerId'))
  if (!playerId) return context.json({ error: 'Player id must be a positive integer.' }, 400)
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  if (tournament.status !== 'published') {
    return context.json({ error: 'Achievements are available after publishing.' }, 409)
  }
  const db = context.env.tournament
  const player = await one<{ id: number }>(
    db,
    'SELECT id FROM players WHERE tournament_id = ? AND id = ?',
    tournament.id,
    playerId,
  )
  if (!player) return context.json({ error: 'Player does not belong to this tournament.' }, 404)
  await recordPlayerAction(db, tournament.id, playerId, 'viewed')
  await recomputeAndPersistAchievements(db, tournament.id)
  const unlocked = await readPlayerAchievements(db, tournament.id, playerId)
  return context.json({
    playerId,
    catalogue: ACHIEVEMENT_DEFINITIONS,
    unlocked,
  })
})

app.patch('/api/tournament/comments', async (context) => {
  const denied = requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['enabled']) || typeof parsed.body.enabled !== 'boolean') {
    return context.json({ error: 'enabled must be a boolean.' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  const updatedAt = new Date().toISOString()
  const result = await context.env.tournament.prepare(
    'UPDATE tournaments SET comments_enabled = ?, updated_at = ? WHERE id = ?',
  ).bind(Number(parsed.body.enabled), updatedAt, tournament.id).run()
  if (!result.success) throw new Error('Unable to update comment settings')
  return context.json({ commentsEnabled: parsed.body.enabled })
})

export default app
