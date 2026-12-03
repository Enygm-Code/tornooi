import { Hono, type Context } from 'hono'
import {
  ACHIEVEMENT_DEFINITIONS,
  type AchievementPlayerAction,
} from '../shared/achievements'
import type { ApiVariables, D1Database, Env } from './types'
import {
  getFailureTimeMs,
  resolveFailureTimes,
  resolveStoredFailureTime,
  validateScoreEntries,
  type ScoreEntryInput,
} from './gameplayRules'
import { recordPlayerAction } from './achievements'
import { afterChange, runAfterResponse } from './background'
import { applyPlayingOrder } from '../shared/domainRules'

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
  order_seed: number
  playing_order_json: string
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
            r.type_settings_snapshot_json, r.round_settings_json,
            rgs.order_seed, rgs.playing_order_json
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
  if (tournament.status !== 'published' && !context.get('adminAuthenticated')) {
    return context.json({ error: 'Scores can be entered after the tournament is published.' }, 409)
  }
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
  if (
    !onlyKeys(parsed.body, ['confirm', 'results']) ||
    parsed.body.confirm !== true ||
    (parsed.body.results !== undefined && !Array.isArray(parsed.body.results))
  ) {
    return context.json({ error: 'Set confirm to true to confirm this group (results optional).' }, 400)
  }
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  if (tournament.status !== 'published' && !context.get('adminAuthenticated')) {
    return context.json({ error: 'Scores can be entered after the tournament is published.' }, 409)
  }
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
  const submitted = parsed.body.results as unknown[] | undefined
  const validated = validateScoreEntries(
    submitted ?? rowsAsInput(await getResults(db, tournament.id, roundId, groupId)),
    roundGroup.play_type_snapshot,
    roundGroup.measurement_snapshot,
    participants.ids,
    true,
  )
  if ('error' in validated) return context.json({ error: validated.error }, 400)
  const resolved = resolveFailureTimes(validated.entries, roundGroup.failure_time_ms)
  if ('error' in resolved) return context.json({ error: resolved.error }, 400)

  // Freeze the playing order that was shown while the group played.
  let storedOrder: number[] = []
  try {
    const value: unknown = JSON.parse(roundGroup.playing_order_json)
    if (Array.isArray(value) && value.every((id) => Number.isSafeInteger(id))) storedOrder = value as number[]
  } catch {
    storedOrder = []
  }
  const frozenOrder = applyPlayingOrder(
    participants.rows.map((row) => row.participant_id),
    { orderSeed: roundGroup.order_seed, playingOrder: storedOrder },
  )

  const now = new Date().toISOString()
  const statements = [
    // Saving the submitted results happens in the same batch as the confirmation.
    ...(submitted === undefined
      ? []
      : [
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
        ]),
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
          SET status = 'confirmed', confirmed_at = ?, playing_order_json = ?, updated_at = ?
        WHERE tournament_id = ? AND round_id = ? AND group_id = ?
          AND status IN ('not_started','in_progress')
          AND EXISTS (SELECT 1 FROM rounds WHERE tournament_id = ? AND id = ? AND status = 'active')`,
    ).bind(now, JSON.stringify(frozenOrder), now, tournament.id, roundId, groupId, tournament.id, roundId),
  ]
  const results = await db.batch(statements)
  if (results.some((result) => !result.success)) throw new Error('Unable to confirm group results')
  if ((results.at(-1)?.meta?.changes ?? 0) !== 1) {
    return context.json({ error: 'Group status changed. Reload and retry.' }, 409)
  }
  await runAfterResponse(context, () => afterChange(context, db, { confirmedGroupId: groupId }))
  const rows = await getResults(db, tournament.id, roundId, groupId)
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
  const givenDescription = parsed.body.description
  if (
    !onlyKeys(parsed.body, ['confirm', 'description', 'results']) ||
    (parsed.body.confirm !== undefined && parsed.body.confirm !== true) ||
    (givenDescription !== undefined &&
      (typeof givenDescription !== 'string' || givenDescription.trim().length > 500)) ||
    !Array.isArray(parsed.body.results)
  ) {
    return context.json({ error: 'Provide confirm: true and a results array.' }, 400)
  }
  const description =
    typeof givenDescription === 'string' && givenDescription.trim().length > 0
      ? givenDescription.trim()
      : 'Scores corrected by admin'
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
      description,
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
  await runAfterResponse(context, () => afterChange(context, db))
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

/** Trims, normalises line endings and collapses 3+ newlines to 2. */
export function normalizeCommentBody(value: string): string {
  return value.replace(/\r\n?/g, '\n').trim().replace(/\n{3,}/g, '\n\n')
}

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
  const body = normalizeCommentBody(parsed.body.body)
  const length = [...body].length
  if (length === 0 || length > 255) {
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
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`comment:${address}`))
  const clientHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const now = new Date()
  const cutoff = new Date(now.getTime() - 30 * 1000).toISOString()
  const createdAt = now.toISOString()
  const db = context.env.tournament
  // One comment per 30 seconds per device address.
  const comment = await db.prepare(
    `INSERT INTO comments (tournament_id, body, client_hash, created_at, player_id)
     SELECT ?, ?, ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM comments WHERE client_hash = ? AND created_at >= ?)
     RETURNING id`,
  ).bind(tournament.id, body, clientHash, createdAt, playerId, clientHash, cutoff).first<{ id: number }>()
  if (!comment) {
    return context.json({ error: 'Please wait a moment before posting another comment.' }, 429, {
      'Retry-After': '30',
    })
  }
  if (tournament.status === 'published') await runAfterResponse(context, () => afterChange(context, db))
  return context.json({ comment: { id: comment.id, body, createdAt } }, 201)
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
  if (recorded) await runAfterResponse(context, () => afterChange(context, db))
  return context.json({ ok: true, playerId, action, recorded })
})

app.get('/api/players/:playerId/achievements', async (context) => {
  const playerId = pathId(context.req.param('playerId'))
  if (!playerId) return context.json({ error: 'Player id must be a positive integer.' }, 400)
  const tournament = await requireTournament(context)
  if (isResponse(tournament)) return tournament
  if (tournament.status !== 'published') {
    return context.json({ error: 'Achievements are available after publishing.' }, 409)
  }
  const rows = await all<{ achievement_key: string; round_id: number | null; earned_at: string }>(
    context.env.tournament,
    `SELECT achievement_key, round_id, earned_at FROM player_achievements
      WHERE tournament_id = ? AND player_id = ? ORDER BY earned_at, achievement_key`,
    tournament.id,
    playerId,
  )
  return context.json({
    playerId,
    catalogue: ACHIEVEMENT_DEFINITIONS,
    unlocked: rows.map((row) => ({ key: row.achievement_key, roundId: row.round_id, earnedAt: row.earned_at })),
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
