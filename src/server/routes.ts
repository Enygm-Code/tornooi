// Routes added to complete the spec: password change, settings/TV, podium ceremony,
// group reopen/cancel/restore, player Joker list and icon, comment delete, Web Push.
import { Hono } from 'hono'
import { jokerBlockReason, playerTeam, teammateOf, type JokerBlockReason } from '../shared/compute'
import { CEREMONY_VIEWS, isThemeKey, TV_VIEWS, type CeremonyView, type TvSlide } from '../shared/model'
import { appendCookie, checkCredential, clearSessionCookie, allowLoginAttempt, isOtherPassword, makeSessionToken, sessionCookie, storePassword } from './auth'
import { afterChange, runAfterResponse } from './background'
import {
  activeTournament,
  isObject,
  isPositiveId,
  onlyKeys,
  pathId,
  readJson,
  requireAdmin,
  validIconKey,
  clientIp,
  type AppEnv,
  type JsonObject,
} from './http'
import { loadSnapshot, parseJsonObject } from './snapshot'
import type { D1Database } from './types'
import { getVapidKeys } from './webpush'

const app = new Hono<AppEnv>()
const encoder = new TextEncoder()

// ------------------------------------------------------------------ passwords

app.post('/api/auth/password', async (context) => {
  const denied = requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const body = parsed.body
  if (
    !onlyKeys(body, ['kind', 'currentPassword', 'newPassword', 'repeatPassword']) ||
    (body.kind !== 'event' && body.kind !== 'admin') ||
    typeof body.currentPassword !== 'string' ||
    typeof body.newPassword !== 'string' ||
    typeof body.repeatPassword !== 'string'
  ) {
    return context.json({ error: 'Provide kind, currentPassword, newPassword and repeatPassword.' }, 400)
  }
  const kind = body.kind
  const limited = await allowLoginAttempt(context.env.tournament, kind, clientIp(context))
  if (!limited.allowed) {
    return context.json({ error: 'Too many attempts. Please wait before trying again.' }, 429, {
      'Retry-After': String(limited.retryAfterSeconds),
    })
  }
  const db = context.env.tournament
  if (!(await checkCredential(db, context.env, kind, body.currentPassword))) {
    return context.json({ error: 'The current password is incorrect.' }, 400)
  }
  if (body.newPassword.length < 8 || encoder.encode(body.newPassword).length > 1024) {
    return context.json({ error: 'The new password must be at least 8 characters.' }, 400)
  }
  if (body.newPassword !== body.repeatPassword) {
    return context.json({ error: 'The repeated password does not match.' }, 400)
  }
  if (await isOtherPassword(db, context.env, kind, body.newPassword)) {
    return context.json({ error: 'The event password and the admin password must be different.' }, 400)
  }
  await storePassword(db, kind, body.newPassword)
  if (kind === 'event') {
    // Every device is logged out, including this one.
    appendCookie(context, clearSessionCookie('event'))
    appendCookie(context, clearSessionCookie('admin'))
    return context.json({ ok: true, loggedOut: true })
  }
  // Keep this admin signed in with a token for the new password version.
  appendCookie(context, sessionCookie('admin', await makeSessionToken(db, 'admin')))
  return context.json({ ok: true, loggedOut: false })
})

// ------------------------------------------------------------------ settings & ceremony

async function readSettingsJson(db: D1Database, tournamentId: number): Promise<JsonObject> {
  const row = await db
    .prepare('SELECT settings_json FROM tournament_settings WHERE tournament_id = ?')
    .bind(tournamentId)
    .first<{ settings_json: string }>()
  return parseJsonObject(row?.settings_json)
}

function intIn(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function validateTv(value: unknown, roundIds: Set<number>): { tv: JsonObject } | { error: string } {
  if (!isObject(value)) return { error: 'tv must be an object.' }
  const allowed = [
    'views',
    'rotate',
    'intervalSeconds',
    'maxEntries',
    'scrollMode',
    'scrollRoundId',
    'spotlight',
    'individualIntervals',
    'slideIntervals',
  ]
  if (!onlyKeys(value, allowed)) return { error: 'Unknown TV setting.' }
  const views = value.views
  if (
    !Array.isArray(views) ||
    views.length === 0 ||
    !views.every((v) => (TV_VIEWS as readonly unknown[]).includes(v)) ||
    new Set(views).size !== views.length
  ) {
    return { error: 'At least one TV screen must stay on.' }
  }
  if (typeof value.rotate !== 'boolean') return { error: 'rotate must be a boolean.' }
  if (!intIn(value.intervalSeconds, 5, 30)) return { error: 'The rotation interval must be 5–30 seconds.' }
  if (!intIn(value.maxEntries, 5, 60)) return { error: 'Entries shown per screen must be 5–60.' }
  if (!['latest_confirmed', 'round', 'far_right'].includes(value.scrollMode as string)) {
    return { error: 'The scroll position is invalid.' }
  }
  if (value.scrollRoundId !== null && !(isPositiveId(value.scrollRoundId) && roundIds.has(value.scrollRoundId))) {
    return { error: 'Choose a round of this tournament for the scroll position.' }
  }
  if (value.scrollMode === 'round' && value.scrollRoundId === null) {
    return { error: 'Choose the round for the scroll position.' }
  }
  if (typeof value.spotlight !== 'boolean') return { error: 'spotlight must be a boolean.' }
  if (typeof value.individualIntervals !== 'boolean') return { error: 'individualIntervals must be a boolean.' }
  const slides: TvSlide[] = ['allround', 'best_single', 'best_team', 'spotlight']
  if (!isObject(value.slideIntervals) || !onlyKeys(value.slideIntervals, slides)) {
    return { error: 'slideIntervals is invalid.' }
  }
  for (const slide of slides) {
    if (!intIn(value.slideIntervals[slide], 5, 30)) return { error: 'Every screen interval must be 5–30 seconds.' }
  }
  return {
    tv: {
      views,
      rotate: value.rotate,
      intervalSeconds: value.intervalSeconds,
      maxEntries: value.maxEntries,
      scrollMode: value.scrollMode,
      scrollRoundId: value.scrollRoundId,
      spotlight: value.spotlight,
      individualIntervals: value.individualIntervals,
      slideIntervals: value.slideIntervals,
    },
  }
}

async function writeSettings(
  db: D1Database,
  tournamentId: number,
  changes: { playerThemeDefault?: string; tvTheme?: string; json?: JsonObject },
) {
  const now = new Date().toISOString()
  // Read, merge and write back, keeping keys this app doesn't use.
  const current = await readSettingsJson(db, tournamentId)
  const merged = JSON.stringify({ ...current, ...(changes.json ?? {}) })
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO tournament_settings (tournament_id, settings_json, updated_at) VALUES (?, '{}', ?)`,
      )
      .bind(tournamentId, now),
    db
      .prepare(
        `UPDATE tournament_settings
            SET player_theme_default = COALESCE(?, player_theme_default),
                tv_theme = COALESCE(?, tv_theme),
                settings_json = ?, updated_at = ?
          WHERE tournament_id = ?`,
      )
      .bind(changes.playerThemeDefault ?? null, changes.tvTheme ?? null, merged, now, tournamentId),
  ])
}

app.patch('/api/settings', async (context) => {
  const denied = requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const body = parsed.body
  if (!onlyKeys(body, ['playerThemeDefault', 'tvTheme', 'tv']) || Object.keys(body).length === 0) {
    return context.json({ error: 'Provide playerThemeDefault, tvTheme and/or tv.' }, 400)
  }
  if (body.playerThemeDefault !== undefined && !isThemeKey(body.playerThemeDefault)) {
    return context.json({ error: 'Unknown player theme.' }, 400)
  }
  if (body.tvTheme !== undefined && !isThemeKey(body.tvTheme)) {
    return context.json({ error: 'Unknown TV theme.' }, 400)
  }
  const db = context.env.tournament
  const tournament = await activeTournament(db)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  let json: JsonObject | undefined
  if (body.tv !== undefined) {
    const rounds = await db.prepare('SELECT id FROM rounds WHERE tournament_id = ?').bind(tournament.id).all<{ id: number }>()
    const tv = validateTv(body.tv, new Set((rounds.results ?? []).map((r) => r.id)))
    if ('error' in tv) return context.json({ error: tv.error }, 400)
    json = { tv: tv.tv }
  }
  await writeSettings(db, tournament.id, {
    playerThemeDefault: body.playerThemeDefault as string | undefined,
    tvTheme: body.tvTheme as string | undefined,
    json,
  })
  return context.json({ ok: true })
})

app.put('/api/ceremony', async (context) => {
  const denied = requireAdmin(context)
  if (denied) return denied
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const value = parsed.body.ceremony
  if (!onlyKeys(parsed.body, ['ceremony']) || value === undefined) {
    return context.json({ error: 'Provide ceremony (null ends the podium).' }, 400)
  }
  let ceremony: { view: CeremonyView; revealed: number } | null = null
  if (value !== null) {
    if (
      !isObject(value) ||
      !onlyKeys(value, ['view', 'revealed']) ||
      !CEREMONY_VIEWS.includes(value.view as CeremonyView) ||
      !intIn(value.revealed, 0, 3)
    ) {
      return context.json({ error: 'The podium state is invalid.' }, 400)
    }
    ceremony = { view: value.view as CeremonyView, revealed: value.revealed as number }
  }
  const tournament = await activeTournament(context.env.tournament)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  await writeSettings(context.env.tournament, tournament.id, { json: { ceremony } })
  return context.json({ ok: true })
})

// ------------------------------------------------------------------ group lifecycle

async function groupContext(context: Parameters<typeof requireAdmin>[0]) {
  const roundId = pathId(context.req.param('roundId'))
  const groupId = pathId(context.req.param('groupId'))
  if (!roundId || !groupId) return { error: context.json({ error: 'roundId and groupId must be positive integers.' }, 400) }
  const parsed = await readJson(context)
  if ('response' in parsed) return { error: parsed.response }
  if (!onlyKeys(parsed.body, ['confirm']) || parsed.body.confirm !== true) {
    return { error: context.json({ error: 'Set confirm to true.' }, 400) }
  }
  const tournament = await activeTournament(context.env.tournament)
  if (!tournament) return { error: context.json({ error: 'No tournament exists.' }, 404) }
  const row = await context.env.tournament
    .prepare(
      `SELECT rgs.status, r.status AS round_status FROM round_group_status rgs
         JOIN rounds r ON r.id = rgs.round_id AND r.tournament_id = rgs.tournament_id
        WHERE rgs.tournament_id = ? AND rgs.round_id = ? AND rgs.group_id = ?`,
    )
    .bind(tournament.id, roundId, groupId)
    .first<{ status: string; round_status: string }>()
  if (!row) return { error: context.json({ error: 'Round or group does not belong to this tournament.' }, 404) }
  return { roundId, groupId, tournament, status: row.status, roundStatus: row.round_status }
}

app.post('/api/rounds/:roundId/groups/:groupId/reopen', async (context) => {
  const denied = requireAdmin(context)
  if (denied) return denied
  const g = await groupContext(context)
  if ('error' in g) return g.error
  if (g.status !== 'confirmed') return context.json({ error: 'Only a confirmed group can be reopened.' }, 409)
  const db = context.env.tournament
  const now = new Date().toISOString()
  const results = await db.batch([
    db
      .prepare(
        `UPDATE round_group_status SET status = 'in_progress', confirmed_at = NULL, updated_at = ?
          WHERE tournament_id = ? AND round_id = ? AND group_id = ? AND status = 'confirmed'`,
      )
      .bind(now, g.tournament.id, g.roundId, g.groupId),
    db
      .prepare('DELETE FROM group_confirmations WHERE tournament_id = ? AND round_id = ? AND group_id = ?')
      .bind(g.tournament.id, g.roundId, g.groupId),
    db
      .prepare(
        `INSERT INTO score_corrections (tournament_id, round_id, group_id, description, before_json, after_json, corrected_at)
         VALUES (?, ?, ?, 'Group reopened for editing', '{}', '{}', ?)`,
      )
      .bind(g.tournament.id, g.roundId, g.groupId, now),
  ])
  if ((results[0]?.meta?.changes ?? 0) !== 1) return context.json({ error: 'Group status changed. Reload and retry.' }, 409)
  await runAfterResponse(context, () => afterChange(context, db))
  return context.json({ ok: true })
})

app.post('/api/rounds/:roundId/groups/:groupId/cancel', async (context) => {
  const denied = requireAdmin(context)
  if (denied) return denied
  const g = await groupContext(context)
  if ('error' in g) return g.error
  if (g.status === 'cancelled') return context.json({ error: 'This group is already cancelled for this round.' }, 409)
  const db = context.env.tournament
  const now = new Date().toISOString()
  const results = await db.batch([
    db
      .prepare(
        `UPDATE round_group_status SET status = 'cancelled', confirmed_at = NULL, updated_at = ?
          WHERE tournament_id = ? AND round_id = ? AND group_id = ? AND status != 'cancelled'`,
      )
      .bind(now, g.tournament.id, g.roundId, g.groupId),
    db
      .prepare('DELETE FROM group_confirmations WHERE tournament_id = ? AND round_id = ? AND group_id = ?')
      .bind(g.tournament.id, g.roundId, g.groupId),
    // Return the Jokers of the group's participants on this round.
    db
      .prepare(
        `DELETE FROM joker_allocations
          WHERE tournament_id = ? AND round_id = ?
            AND player_id IN (
              SELECT tm.player_id FROM group_teams gt JOIN team_members tm ON tm.team_id = gt.team_id
               WHERE gt.tournament_id = ? AND gt.group_id = ?)`,
      )
      .bind(g.tournament.id, g.roundId, g.tournament.id, g.groupId),
  ])
  if ((results[0]?.meta?.changes ?? 0) !== 1) return context.json({ error: 'Group status changed. Reload and retry.' }, 409)
  await runAfterResponse(context, () => afterChange(context, db, { reevaluateQueue: true }))
  return context.json({ ok: true })
})

app.post('/api/rounds/:roundId/groups/:groupId/restore', async (context) => {
  const denied = requireAdmin(context)
  if (denied) return denied
  const g = await groupContext(context)
  if ('error' in g) return g.error
  if (g.status !== 'cancelled') return context.json({ error: 'This group is not cancelled.' }, 409)
  const db = context.env.tournament
  const now = new Date().toISOString()
  // Restored groups continue as a draft (results kept) or start fresh; they must be confirmed again.
  const result = await db
    .prepare(
      `UPDATE round_group_status
          SET status = CASE WHEN EXISTS (
                SELECT 1 FROM results res WHERE res.round_id = round_group_status.round_id
                   AND res.group_id = round_group_status.group_id) THEN 'in_progress' ELSE 'not_started' END,
              updated_at = ?
        WHERE tournament_id = ? AND round_id = ? AND group_id = ? AND status = 'cancelled'`,
    )
    .bind(now, g.tournament.id, g.roundId, g.groupId)
    .run()
  if ((result.meta?.changes ?? 0) !== 1) return context.json({ error: 'Group status changed. Reload and retry.' }, 409)
  await runAfterResponse(context, () => afterChange(context, db, { reevaluateQueue: true }))
  return context.json({ ok: true })
})

// ------------------------------------------------------------------ player Jokers & icon

const JOKER_REASON_TEXT: Record<JokerBlockReason, string> = {
  cancelled: 'is cancelled',
  not_allowed: "doesn't allow Jokers",
  started: 'has already started',
  need_team: 'is a Duo round and needs a complete team',
}

app.put('/api/players/:playerId/jokers', async (context) => {
  const playerId = pathId(context.req.param('playerId'))
  if (!playerId) return context.json({ error: 'Player id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const roundIds = parsed.body.roundIds
  if (
    !onlyKeys(parsed.body, ['roundIds']) ||
    !Array.isArray(roundIds) ||
    !roundIds.every(isPositiveId) ||
    new Set(roundIds).size !== roundIds.length ||
    roundIds.length > 10
  ) {
    return context.json({ error: 'roundIds must be a list of distinct round ids.' }, 400)
  }
  const db = context.env.tournament
  const admin = context.get('adminAuthenticated')
  const s = await loadSnapshot(db, { admin: true })
  const t = s.tournament
  if (!t) return context.json({ error: 'No tournament exists.' }, 404)
  if (!admin && (t.status !== 'published' || !t.jokerAllocationOpen)) {
    return context.json({ error: 'Joker allocation is currently closed.' }, 409)
  }
  const player = s.players.find((p) => p.id === playerId)
  if (!player) return context.json({ error: 'Player does not belong to this tournament.' }, 404)
  const roundById = new Map(s.rounds.map((r) => [r.id, r]))
  if (!roundIds.every((id) => roundById.has(id))) {
    return context.json({ error: 'A round does not belong to this tournament.' }, 400)
  }
  const max = t.maxJokersPerPlayer
  if (roundIds.length > max) return context.json({ error: `Too many rounds selected (maximum ${max}).` }, 400)

  const current = new Set(s.jokers.filter((j) => j.playerId === playerId).map((j) => j.roundId))
  const desired = new Set(roundIds as number[])
  const added = [...desired].filter((id) => !current.has(id))
  const removed = [...current].filter((id) => !desired.has(id))
  for (const roundId of [...added, ...removed]) {
    const round = roundById.get(roundId)
    if (!round) continue
    const reason = jokerBlockReason(s, playerId, round)
    // Removing a Joker from a cancelled round or a round without Jokers is always allowed.
    if (reason && (added.includes(roundId) || reason === 'started' || reason === 'need_team')) {
      return context.json({ error: `Round ${round.roundNumber} ${JOKER_REASON_TEXT[reason]}.` }, 409)
    }
  }

  const team = playerTeam(s, playerId)
  const mate = teammateOf(s, playerId)
  if (mate) {
    const mateRounds = new Set(s.jokers.filter((j) => j.playerId === mate.id).map((j) => j.roundId))
    for (const roundId of added) if (roundById.get(roundId)?.playType === 'duo') mateRounds.add(roundId)
    for (const roundId of removed) if (roundById.get(roundId)?.playType === 'duo') mateRounds.delete(roundId)
    if (mateRounds.size > max) {
      return context.json(
        { error: `Your teammate ${mate.name} has already reached the limit of ${max} Jokers.` },
        409,
      )
    }
  }

  const now = new Date().toISOString()
  const statements = []
  for (const roundId of removed) {
    const round = roundById.get(roundId)!
    if (round.playType === 'duo' && team) {
      statements.push(
        db
          .prepare('DELETE FROM joker_allocations WHERE tournament_id = ? AND round_id = ? AND (team_id = ? OR player_id IN (?, ?))')
          .bind(t.id, roundId, team.id, team.memberIds[0] ?? playerId, team.memberIds[1] ?? playerId),
      )
    } else {
      statements.push(
        db.prepare('DELETE FROM joker_allocations WHERE tournament_id = ? AND round_id = ? AND player_id = ?').bind(t.id, roundId, playerId),
      )
    }
  }
  for (const roundId of added) {
    const round = roundById.get(roundId)!
    const owners = round.playType === 'duo' && team ? team.memberIds : [playerId]
    for (const ownerId of owners) {
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO joker_allocations (tournament_id, round_id, player_id, team_id, assigned_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(t.id, roundId, ownerId, round.playType === 'duo' && team ? team.id : null, now),
      )
    }
  }
  if (statements.length > 0) await db.batch(statements)
  await runAfterResponse(context, () => afterChange(context, db))
  return context.json({ ok: true })
})

app.put('/api/players/:playerId/icon', async (context) => {
  const playerId = pathId(context.req.param('playerId'))
  if (!playerId) return context.json({ error: 'Player id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const iconKey = parsed.body.iconKey
  if (!onlyKeys(parsed.body, ['iconKey']) || (iconKey !== null && !validIconKey(iconKey))) {
    return context.json({ error: 'Provide a valid iconKey or null.' }, 400)
  }
  const db = context.env.tournament
  const tournament = await activeTournament(db)
  if (!tournament || (tournament.status !== 'published' && !context.get('adminAuthenticated'))) {
    return context.json({ error: 'There is no published tournament.' }, 409)
  }
  const result = await db
    .prepare('UPDATE players SET icon_key = ?, updated_at = ? WHERE tournament_id = ? AND id = ?')
    .bind(iconKey, new Date().toISOString(), tournament.id, playerId)
    .run()
  if ((result.meta?.changes ?? 0) !== 1) return context.json({ error: 'Player does not belong to this tournament.' }, 404)
  await runAfterResponse(context, () => afterChange(context, db))
  return context.json({ ok: true })
})

// ------------------------------------------------------------------ comments (admin delete)

app.delete('/api/comments/:id', async (context) => {
  const denied = requireAdmin(context)
  if (denied) return denied
  const id = pathId(context.req.param('id'))
  if (!id) return context.json({ error: 'Comment id must be a positive integer.' }, 400)
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (parsed.body.confirm !== true) return context.json({ error: 'Set confirm to true to delete this comment.' }, 400)
  const tournament = await activeTournament(context.env.tournament)
  if (!tournament) return context.json({ error: 'No tournament exists.' }, 404)
  const result = await context.env.tournament
    .prepare('DELETE FROM comments WHERE tournament_id = ? AND id = ?')
    .bind(tournament.id, id)
    .run()
  if ((result.meta?.changes ?? 0) !== 1) return context.json({ error: 'Comment not found.' }, 404)
  return context.json({ ok: true })
})

// ------------------------------------------------------------------ Web Push

app.get('/api/push/key', async (context) => {
  const keys = await getVapidKeys(context.env.tournament)
  return context.json({ publicKey: keys.publicKey })
})

const B64URL = /^[A-Za-z0-9_-]+$/

app.post('/api/push/subscribe', async (context) => {
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  const body = parsed.body
  const sub = body.subscription
  if (
    !onlyKeys(body, ['playerId', 'lang', 'subscription']) ||
    !isPositiveId(body.playerId) ||
    (body.lang !== 'en' && body.lang !== 'nl') ||
    !isObject(sub) ||
    typeof sub.endpoint !== 'string' ||
    sub.endpoint.length > 2048 ||
    !isObject(sub.keys) ||
    typeof sub.keys.p256dh !== 'string' ||
    typeof sub.keys.auth !== 'string' ||
    !B64URL.test(sub.keys.p256dh) ||
    !B64URL.test(sub.keys.auth) ||
    sub.keys.p256dh.length > 200 ||
    sub.keys.auth.length > 100
  ) {
    return context.json({ error: 'The push subscription is invalid.' }, 400)
  }
  let endpoint: URL
  try {
    endpoint = new URL(sub.endpoint)
  } catch {
    return context.json({ error: 'The push subscription is invalid.' }, 400)
  }
  if (endpoint.protocol !== 'https:') return context.json({ error: 'The push subscription is invalid.' }, 400)
  const db = context.env.tournament
  const tournament = await activeTournament(db)
  if (!tournament || tournament.status !== 'published') {
    return context.json({ error: 'There is no published tournament.' }, 409)
  }
  const player = await db
    .prepare('SELECT id FROM players WHERE tournament_id = ? AND id = ?')
    .bind(tournament.id, body.playerId)
    .first()
  if (!player) return context.json({ error: 'Player does not belong to this tournament.' }, 404)
  const now = new Date().toISOString()
  await db
    .prepare(
      `INSERT INTO push_subscriptions (tournament_id, player_id, endpoint, p256dh, auth, lang, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET tournament_id = excluded.tournament_id, player_id = excluded.player_id,
         p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang, updated_at = excluded.updated_at`,
    )
    .bind(tournament.id, body.playerId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, body.lang, now, now)
    .run()
  await runAfterResponse(context, () => afterChange(context, db))
  return context.json({ ok: true })
})

app.post('/api/push/unsubscribe', async (context) => {
  const parsed = await readJson(context)
  if ('response' in parsed) return parsed.response
  if (!onlyKeys(parsed.body, ['endpoint']) || typeof parsed.body.endpoint !== 'string' || parsed.body.endpoint.length > 2048) {
    return context.json({ error: 'Provide the subscription endpoint.' }, 400)
  }
  await context.env.tournament.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(parsed.body.endpoint).run()
  return context.json({ ok: true })
})

export default app
