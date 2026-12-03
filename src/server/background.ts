// Work that runs after the response (waitUntil): achievements evaluation and the
// "next round" push notifications with the waiting queue (section 16).
import type { Context } from 'hono'
import { ACHIEVEMENT_DEFINITIONS } from '../shared/achievements'
import { nextRoundForGroup, playerRoundTitle } from '../shared/compute'
import type { StateSnapshot } from '../shared/model'
import { recomputeAndPersistAchievements, type StoredUnlock } from './achievements'
import { loadSnapshot } from './snapshot'
import type { D1Database } from './types'
import { getVapidKeys, sendPush, type PushMessage } from './webpush'

/** Runs a task after the response when possible; errors are logged and never affect the request. */
export function runAfterResponse(context: Context, task: () => Promise<unknown>): Promise<void> {
  const safe = task().then(
    () => undefined,
    (error: unknown) => console.error('Background task failed', error),
  )
  try {
    context.executionCtx.waitUntil(safe)
    return Promise.resolve()
  } catch {
    // No execution context (tests): wait for it inline.
    return safe
  }
}

interface SubscriptionRow {
  id: number
  player_id: number
  endpoint: string
  p256dh: string
  auth: string
  lang: 'en' | 'nl'
}

type Lang = 'en' | 'nl'

function groupPlayerIds(s: StateSnapshot, groupId: number): number[] {
  const group = s.groups.find((g) => g.id === groupId)
  return (group?.teamIds ?? []).flatMap((teamId) => s.teams.find((t) => t.id === teamId)?.memberIds ?? [])
}

async function subscriptionsFor(db: D1Database, tournamentId: number, playerIds: number[]): Promise<SubscriptionRow[]> {
  if (playerIds.length === 0) return []
  const result = await db
    .prepare(
      `SELECT id, player_id, endpoint, p256dh, auth, lang FROM push_subscriptions
        WHERE tournament_id = ? AND player_id IN (${playerIds.map(() => '?').join(',')})`,
    )
    .bind(tournamentId, ...playerIds)
    .all<SubscriptionRow>()
  return result.results ?? []
}

async function deliver(
  db: D1Database,
  subject: string,
  rows: SubscriptionRow[],
  message: (lang: Lang, row: SubscriptionRow) => PushMessage,
) {
  if (rows.length === 0) return
  const keys = await getVapidKeys(db)
  await Promise.all(
    rows.map(async (row) => {
      const status = await sendPush(keys, row, message(row.lang === 'nl' ? 'nl' : 'en', row), subject)
      if (status === 404 || status === 410) {
        await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(row.endpoint).run()
      } else if (status >= 400 || status === 0) {
        console.warn('Push service answered', status)
      }
    }),
  )
}

type GroupResult = ReturnType<typeof nextRoundForGroup>

function nextMessage(s: StateSnapshot, groupId: number, result: GroupResult, lang: Lang, playerId: number): PushMessage | null {
  const group = s.groups.find((g) => g.id === groupId)?.name ?? ''
  const tag = `next-${playerId}`
  if (result.status === 'round') {
    const round = s.rounds.find((r) => r.id === result.round.id)
    if (!round) return null
    const title = playerRoundTitle(round)
    return lang === 'nl'
      ? {
          title: `Volgende: Ronde ${round.roundNumber}`,
          body: `${group}: ${title} op ${round.tableName} is vrij. Tik om de ronde te openen.`,
          url: `/rounds/${round.id}`,
          tag,
        }
      : {
          title: `Next: Round ${round.roundNumber}`,
          body: `${group}: ${title} on ${round.tableName} is free. Tap to open the round.`,
          url: `/rounds/${round.id}`,
          tag,
        }
  }
  if (result.status === 'wait') {
    return lang === 'nl'
      ? {
          title: 'Alle machines zijn bezet',
          body: `${group}: even geduld, je krijgt een melding zodra er een machine vrij is.`,
          url: '/',
          tag,
        }
      : {
          title: 'All machines are busy',
          body: `${group}: wait a moment, you'll get a notification as soon as a machine is free.`,
          url: '/',
          tag,
        }
  }
  if (result.status === 'done') {
    return lang === 'nl'
      ? { title: 'Je hebt alle rondes gespeeld 🎉', body: `${group}: goed gespeeld! Hou het klassement in de gaten.`, url: '/standings', tag }
      : { title: "You've played all rounds 🎉", body: `${group}: well played! Keep an eye on the standings.`, url: '/standings', tag }
  }
  return null
}

async function notifyGroup(db: D1Database, subject: string, s: StateSnapshot, groupId: number, result: GroupResult) {
  const rows = await subscriptionsFor(db, s.tournament!.id, groupPlayerIds(s, groupId))
  const usable = rows.filter((row) => nextMessage(s, groupId, result, 'en', row.player_id) !== null)
  await deliver(db, subject, usable, (lang, row) => nextMessage(s, groupId, result, lang, row.player_id)!)
}

/**
 * Evaluates the waiting queue (oldest first) and then the confirming group.
 * A group that gets a free round is notified and leaves the queue; that round is
 * reserved for the rest of the pass. Done or playing groups leave the queue.
 */
export async function runPushPass(db: D1Database, subject: string, confirmingGroupId: number | null) {
  const s = await loadSnapshot(db, { admin: true })
  if (!s.tournament || s.tournament.status !== 'published') return
  const tournamentId = s.tournament.id
  const waiting =
    (
      await db
        .prepare('SELECT group_id FROM push_waiting_groups WHERE tournament_id = ? ORDER BY waiting_since, group_id')
        .bind(tournamentId)
        .all<{ group_id: number }>()
    ).results ?? []
  const reserved = new Set<number>()
  const leaveQueue = (groupId: number) =>
    db.prepare('DELETE FROM push_waiting_groups WHERE group_id = ?').bind(groupId).run()

  for (const { group_id: groupId } of waiting) {
    if (groupId === confirmingGroupId) continue
    const result = nextRoundForGroup(s, groupId, reserved)
    if (result.status === 'round') {
      reserved.add(result.round.id)
      await leaveQueue(groupId)
      await notifyGroup(db, subject, s, groupId, result)
    } else if (result.status !== 'wait') {
      await leaveQueue(groupId)
    }
  }

  if (confirmingGroupId !== null && s.groups.some((g) => g.id === confirmingGroupId)) {
    const result = nextRoundForGroup(s, confirmingGroupId, reserved)
    if (result.status === 'round') {
      reserved.add(result.round.id)
      await leaveQueue(confirmingGroupId)
      await notifyGroup(db, subject, s, confirmingGroupId, result)
    } else if (result.status === 'wait') {
      await db
        .prepare(
          `INSERT OR IGNORE INTO push_waiting_groups (group_id, tournament_id, waiting_since) VALUES (?, ?, ?)`,
        )
        .bind(confirmingGroupId, tournamentId, new Date().toISOString())
        .run()
      await notifyGroup(db, subject, s, confirmingGroupId, result)
    } else {
      await leaveQueue(confirmingGroupId)
      if (result.status === 'done') await notifyGroup(db, subject, s, confirmingGroupId, result)
    }
  }
}

const RARITY = new Map<string, string>(ACHIEVEMENT_DEFINITIONS.map((a) => [a.key, a.rarity]))
const NAMES = new Map<string, string>(ACHIEVEMENT_DEFINITIONS.map((a) => [a.key, a.name]))

/** Push only for Rare and Very rare unlocks. */
export async function pushRareUnlocks(db: D1Database, subject: string, unlocks: StoredUnlock[]) {
  const rare = unlocks.filter((u) => RARITY.get(u.key) === 'Rare' || RARITY.get(u.key) === 'Very rare')
  if (rare.length === 0) return
  const tournament = await db
    .prepare(`SELECT id FROM tournaments WHERE singleton_key = 'active' AND status = 'published'`)
    .first<{ id: number }>()
  if (!tournament) return
  for (const unlock of rare) {
    const rows = await subscriptionsFor(db, tournament.id, [unlock.playerId])
    const veryRare = RARITY.get(unlock.key) === 'Very rare'
    const name = NAMES.get(unlock.key) ?? unlock.key
    await deliver(db, subject, rows, (lang) =>
      lang === 'nl'
        ? {
            title: `🏅 ${veryRare ? 'Zeer zeldzame' : 'Zeldzame'} prestatie behaald!`,
            body: `${name} — tik om je prestaties te bekijken.`,
            url: '/achievements',
            tag: `achievement-${unlock.playerId}`,
          }
        : {
            title: `🏅 ${veryRare ? 'Very rare' : 'Rare'} achievement unlocked!`,
            body: `${name} — tap to see your achievements.`,
            url: '/achievements',
            tag: `achievement-${unlock.playerId}`,
          },
    )
  }
}

/** The VAPID subject: the app's https origin. */
export function pushSubject(context: Context): string {
  const origin = new URL(context.req.url).origin
  return origin.startsWith('http://') && !origin.includes('localhost') && !origin.includes('127.0.0.1')
    ? origin.replace('http://', 'https://')
    : origin
}

export interface AfterChangeOptions {
  /** A group that was just confirmed: run the full push pass for it. */
  confirmedGroupId?: number
  /** Admin changes that free or remove rounds: re-evaluate the waiting queue. */
  reevaluateQueue?: boolean
}

/** Achievements + push after a change. Always call through runAfterResponse. */
export async function afterChange(context: Context, db: D1Database, options: AfterChangeOptions = {}) {
  const subject = pushSubject(context)
  const unlocks = await recomputeAndPersistAchievements(db)
  if (options.confirmedGroupId !== undefined) {
    await runPushPass(db, subject, options.confirmedGroupId)
  } else if (options.reevaluateQueue) {
    await runPushPass(db, subject, null)
  }
  await pushRareUnlocks(db, subject, unlocks)
}
