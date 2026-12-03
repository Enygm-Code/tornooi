// Evaluates achievements from the shared snapshot + compute modules and stores new
// unlocks (INSERT OR IGNORE, never deleted). Runs only while the tournament is published.
import {
  ACHIEVEMENT_DEFINITIONS,
  evaluateAchievements,
  type AchievementEvaluationInput,
  type AchievementJokerAllocation,
  type AchievementKey,
  type AchievementPlayerAction,
  type AchievementRound,
  type AchievementUnlock,
} from '../shared/achievements'
import {
  allroundRankHistory,
  computeAll,
  computeSpotlight,
  playerGroupId,
  spotlightPlayerIds,
} from '../shared/compute'
import type { JokerInfo, StateSnapshot } from '../shared/model'
import { loadSnapshot } from './snapshot'
import type { D1Database } from './types'

const KEYS = new Set<string>(ACHIEVEMENT_DEFINITIONS.map((a) => a.key))

function isAchievementKey(value: string): value is AchievementKey {
  return KEYS.has(value)
}

export function makeJokerAllocations(rows: readonly JokerInfo[]): AchievementJokerAllocation[] {
  const grouped = new Map<string, { roundId: number; playerIds: Set<number>; assignedAt: number }>()
  for (const row of rows) {
    const key = row.teamId === null ? `${row.roundId}:p:${row.playerId}` : `${row.roundId}:t:${row.teamId}`
    const at = Date.parse(row.assignedAt)
    const item = grouped.get(key) ?? { roundId: row.roundId, playerIds: new Set<number>(), assignedAt: at }
    item.playerIds.add(row.playerId)
    if (Number.isFinite(at)) item.assignedAt = Math.max(item.assignedAt, at)
    grouped.set(key, item)
  }
  return [...grouped.values()].map((item) => ({
    roundId: item.roundId,
    playerIds: [...item.playerIds].sort((a, b) => a - b),
    assignedAt: item.assignedAt,
  }))
}

export interface ExtraFacts {
  actions: { playerId: number; action: AchievementPlayerAction }[]
  commenterPlayerIds: number[]
  pushSubscriberPlayerIds: number[]
}

/** Builds the pure evaluation input from a snapshot (exported for tests). */
export function buildAchievementInput(s: StateSnapshot, facts: ExtraFacts): AchievementEvaluationInput {
  const computed = computeAll(s)
  const history = allroundRankHistory(s, computed.rankings)
  const totals = new Map<string, number>(history.map((h) => [`${h.roundId}:${h.playerId}`, h.total]))
  const rounds: AchievementRound[] = computed.rankings.map((ranking) => {
    const round = s.rounds.find((r) => r.id === ranking.roundId)!
    const statuses = s.roundGroups.filter((rg) => rg.roundId === round.id)
    const activeGroups = new Set(statuses.filter((rg) => rg.status !== 'cancelled').map((rg) => rg.groupId))
    return {
      id: round.id,
      roundNumber: round.roundNumber,
      complete: ranking.complete,
      cancelled: ranking.cancelled,
      playMode: round.playType,
      scoreKind: round.measurement,
      winningMethod: round.winningMethod,
      confirmedGroups: Object.fromEntries(statuses.map((rg) => [rg.groupId, rg.status === 'confirmed'])),
      entries: ranking.entries
        .filter((e) => activeGroups.has(e.groupId))
        .map((e) => ({
          playerIds: e.playerIds,
          groupId: e.groupId,
          rank: e.rank,
          score: e.rawScore,
          timeMs: e.rawTimeMs,
          isNA: e.isFailure,
          sortKey: e.sortKey,
        })),
      ...(ranking.complete
        ? {
            allroundEntries: s.players.map((p) => ({
              playerIds: [p.id],
              total: totals.get(`${round.id}:${p.id}`) ?? 0,
            })),
          }
        : {}),
    }
  })
  const spotlight = s.settings.tv.spotlight ? computeSpotlight(s, computed) : null
  return {
    players: s.players.map((p) => ({ id: p.id, groupId: playerGroupId(s, p.id) ?? -1 })),
    rounds,
    jokerAllocations: makeJokerAllocations(s.jokers),
    maxJokers: s.tournament?.maxJokersPerPlayer ?? 0,
    existingUnlocks: s.achievements
      .filter((a) => isAchievementKey(a.key))
      .map((a) => ({ playerId: a.playerId, key: a.key as AchievementKey })),
    playerActions: facts.actions,
    commenterPlayerIds: facts.commenterPlayerIds,
    spotlightPlayerIds: spotlightPlayerIds(spotlight),
    pushSubscriberPlayerIds: facts.pushSubscriberPlayerIds,
    personalIconPlayerIds: s.players.filter((p) => p.iconKey !== null).map((p) => p.id),
  }
}

async function readFacts(db: D1Database, tournamentId: number): Promise<ExtraFacts> {
  const [actions, comments, subs] = await db.batch([
    db.prepare(`SELECT player_id, action FROM player_actions WHERE tournament_id = ?`).bind(tournamentId),
    db
      .prepare(`SELECT DISTINCT player_id FROM comments WHERE tournament_id = ? AND player_id IS NOT NULL`)
      .bind(tournamentId),
    db.prepare(`SELECT DISTINCT player_id FROM push_subscriptions WHERE tournament_id = ?`).bind(tournamentId),
  ])
  return {
    actions: ((actions.results ?? []) as { player_id: number; action: AchievementPlayerAction }[]).map((r) => ({
      playerId: r.player_id,
      action: r.action,
    })),
    commenterPlayerIds: ((comments.results ?? []) as { player_id: number }[]).map((r) => r.player_id),
    pushSubscriberPlayerIds: ((subs.results ?? []) as { player_id: number }[]).map((r) => r.player_id),
  }
}

export interface StoredUnlock extends AchievementUnlock {
  roundId: number | null
}

/**
 * Evaluates every rule and stores new unlocks with the current time and the
 * triggering round (lowest round number). Returns the newly stored unlocks.
 */
export async function recomputeAndPersistAchievements(db: D1Database): Promise<StoredUnlock[]> {
  const s = await loadSnapshot(db, { admin: true })
  if (!s.tournament || s.tournament.status !== 'published') return []
  const facts = await readFacts(db, s.tournament.id)
  const unlocks = evaluateAchievements(buildAchievementInput(s, facts))
  if (unlocks.length === 0) return []
  const roundIdByNumber = new Map(s.rounds.map((r) => [r.roundNumber, r.id]))
  const now = new Date().toISOString()
  const stored = unlocks.map((u) => ({
    ...u,
    roundId: u.triggeringRoundNumber === undefined ? null : roundIdByNumber.get(u.triggeringRoundNumber) ?? null,
  }))
  const results = await db.batch(
    stored.map((u) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO player_achievements (tournament_id, player_id, achievement_key, round_id, earned_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(s.tournament!.id, u.playerId, u.key, u.roundId, now),
    ),
  )
  // Only report rows that were really inserted (the other app may have stored them first).
  return stored.filter((_, index) => (results[index]?.meta?.changes ?? 0) > 0)
}

export async function recordPlayerAction(
  db: D1Database,
  tournamentId: number,
  playerId: number,
  action: AchievementPlayerAction,
): Promise<boolean> {
  const result = await db
    .prepare(`INSERT OR IGNORE INTO player_actions (player_id, tournament_id, action, created_at) VALUES (?, ?, ?, ?)`)
    .bind(playerId, tournamentId, action, new Date().toISOString())
    .run()
  return (result.meta?.changes ?? 0) > 0
}
