import {
  ACHIEVEMENT_DEFINITIONS,
  evaluateAchievements,
  type AchievementAllroundEntry,
  type AchievementEvaluationInput,
  type AchievementJokerAllocation,
  type AchievementKey,
  type AchievementPlayerAction,
  type AchievementRound,
  type AchievementRoundEntry,
  type AchievementUnlock,
} from '../shared/achievements'
import {
  countRealPlayers,
  getRoundSortKey,
  pointsForRank,
  rankResultsBySortKey,
  roundToTwoDecimals,
  type RoundSortDefinition,
} from '../shared/domainRules'
import { getFailureTimeMs, resolveStoredFailureTime } from './gameplayRules'
import type { D1Database } from './types'

interface TournamentRow {
  id: number
  status: 'draft' | 'published'
  max_jokers_per_player: number
}

interface PlayerRow {
  id: number
  group_id: number | null
  icon_key: string | null
}

interface RoundRow {
  id: number
  round_number: number
  play_type_snapshot: 'single' | 'duo'
  measurement_snapshot: 'score' | 'time'
  winning_method_snapshot: 'highest' | 'lowest' | 'closest'
  target_score: number | null
  type_settings_snapshot_json: string
  round_settings_json: string
  status: 'active' | 'cancelled'
}

interface RoundGroupRow {
  round_id: number
  group_id: number
  status: 'not_started' | 'in_progress' | 'confirmed' | 'cancelled'
}

interface TeamMemberRow {
  group_id: number
  team_id: number
  player_id: number | null
  is_dummy: number
}

interface ResultRow {
  round_id: number
  group_id: number
  result_kind: 'player' | 'team'
  player_id: number | null
  team_id: number | null
  raw_score: number | null
  raw_time_ms: number | null
  is_failure: number
}

interface JokerRow {
  round_id: number
  player_id: number
  team_id: number | null
  assigned_at: string
}

interface ExistingUnlockRow {
  player_id: number
  achievement_key: string
}

interface PlayerActionRow {
  player_id: number
  action: AchievementPlayerAction
}

interface GroupSize {
  readonly cancelled: boolean
  readonly realPlayers: number
  readonly completeRealTeams: number
}

export interface PlayerAchievementRecord {
  readonly key: AchievementKey
  readonly earnedAt: string
  readonly roundNumber: number | null
}

export interface PlayerAchievementsResponse {
  readonly playerId: number
  readonly catalogue: typeof ACHIEVEMENT_DEFINITIONS
  readonly unlocked: readonly PlayerAchievementRecord[]
}

async function all<T>(db: D1Database, sql: string, ...values: unknown[]): Promise<T[]> {
  const result = await db.prepare(sql).bind(...values).all<T>()
  if (!result.success) throw new Error('Achievement database query failed')
  return result.results ?? []
}

async function one<T>(
  db: D1Database,
  sql: string,
  ...values: unknown[]
): Promise<T | null> {
  return db.prepare(sql).bind(...values).first<T>()
}

function isAchievementKey(value: string): value is AchievementKey {
  return ACHIEVEMENT_DEFINITIONS.some((achievement) => achievement.key === value)
}

function groupSizesForRound(
  roundGroups: readonly RoundGroupRow[],
  teams: readonly TeamMemberRow[],
): GroupSize[] {
  return roundGroups.map((group) => {
    const groupTeams = new Map<number, Set<number>>()
    for (const team of teams) {
      if (team.group_id !== group.group_id || team.is_dummy || team.player_id === null) continue
      const members = groupTeams.get(team.team_id) ?? new Set<number>()
      members.add(team.player_id)
      groupTeams.set(team.team_id, members)
    }
    return {
      cancelled: group.status === 'cancelled',
      realPlayers: [...groupTeams.values()].reduce((count, members) => count + members.size, 0),
      completeRealTeams: [...groupTeams.values()].filter((members) => members.size === 2).length,
    }
  })
}

function makeJokerAllocations(rows: readonly JokerRow[]): AchievementJokerAllocation[] {
  const grouped = new Map<string, { roundId: number; playerIds: Set<number>; assignedAt: number }>()
  for (const row of rows) {
    const key = row.team_id === null
      ? `${row.round_id}:player:${row.player_id}`
      : `${row.round_id}:team:${row.team_id}`
    const allocation = grouped.get(key) ?? {
      roundId: row.round_id,
      playerIds: new Set<number>(),
      assignedAt: Date.parse(row.assigned_at),
    }
    allocation.playerIds.add(row.player_id)
    const assignedAt = Date.parse(row.assigned_at)
    if (Number.isFinite(assignedAt)) {
      allocation.assignedAt = Math.max(allocation.assignedAt, assignedAt)
    }
    grouped.set(key, allocation)
  }
  return [...grouped.values()].map(({ roundId, playerIds, assignedAt }) => ({
    roundId,
    playerIds: [...playerIds].sort((left, right) => left - right),
    assignedAt,
  }))
}

function makeRoundEntries(
  round: RoundRow,
  results: readonly ResultRow[],
  teamMembers: readonly TeamMemberRow[],
  includedGroupIds: ReadonlySet<number>,
): AchievementRoundEntry[] {
  const definition: RoundSortDefinition = {
    scoreKind: round.measurement_snapshot,
    winningMethod: round.winning_method_snapshot,
    targetScore: round.target_score,
  }
  const membersByTeam = new Map<number, number[]>()
  for (const member of teamMembers) {
    if (member.is_dummy || member.player_id === null) continue
    const members = membersByTeam.get(member.team_id) ?? []
    members.push(member.player_id)
    membersByTeam.set(member.team_id, members)
  }
  const failureTime = getFailureTimeMs(
    round.type_settings_snapshot_json,
    round.round_settings_json,
  )
  const entries = results
    .filter((result) => result.round_id === round.id && includedGroupIds.has(result.group_id))
    .map((result) => {
      const playerIds = result.result_kind === 'player'
        ? (result.player_id === null ? [] : [result.player_id])
        : [...new Set(membersByTeam.get(result.team_id ?? -1) ?? [])]
      const timeMs = resolveStoredFailureTime(
        Boolean(result.is_failure),
        result.raw_time_ms,
        failureTime,
      )
      return {
        groupId: result.group_id,
        playerIds,
        score: result.raw_score,
        timeMs,
        isNA: Boolean(result.is_failure),
        sortKey: getRoundSortKey(definition, {
          rawScore: result.raw_score,
          rawTimeMs: timeMs,
        }),
      }
    })
    .filter((entry) => entry.playerIds.length > 0)
  const ranked = rankResultsBySortKey(
    definition,
    entries.map(({ score, timeMs }) => ({ rawScore: score, rawTimeMs: timeMs })),
  )
  return entries.map((entry, index) => ({
    playerIds: entry.playerIds,
    groupId: entry.groupId,
    rank: ranked[index].rank,
    score: entry.score,
    timeMs: entry.timeMs,
    isNA: entry.isNA,
    sortKey: entry.sortKey,
  }))
}

function buildRoundSummaries(
  rounds: readonly RoundRow[],
  statuses: readonly RoundGroupRow[],
  results: readonly ResultRow[],
  teamMembers: readonly TeamMemberRow[],
  jokers: readonly AchievementJokerAllocation[],
  players: readonly PlayerRow[],
): AchievementRound[] {
  const totals = new Map(players.map(({ id }) => [id, 0]))
  const jokerPlayersByRound = new Map<number, Set<number>>()
  for (const joker of jokers) {
    const ids = jokerPlayersByRound.get(joker.roundId) ?? new Set<number>()
    for (const playerId of joker.playerIds) ids.add(playerId)
    jokerPlayersByRound.set(joker.roundId, ids)
  }

  const sortedRounds = [...rounds].sort(
    (left, right) => left.round_number - right.round_number || left.id - right.id,
  )
  return sortedRounds.map((round) => {
    const groupStatuses = statuses.filter((status) => status.round_id === round.id)
    const complete =
      round.status === 'active' &&
      groupStatuses.length > 0 &&
      groupStatuses.some((status) => status.status === 'confirmed') &&
      groupStatuses.every((status) =>
        status.status === 'confirmed' || status.status === 'cancelled',
      )
    const includedGroupIds = new Set(
      groupStatuses
        .filter((status) => status.status !== 'cancelled')
        .map((status) => status.group_id),
    )
    const entries = makeRoundEntries(round, results, teamMembers, includedGroupIds)
    const summary: AchievementRound = {
      id: round.id,
      roundNumber: round.round_number,
      complete,
      cancelled: round.status === 'cancelled',
      playMode: round.play_type_snapshot,
      scoreKind: round.measurement_snapshot,
      winningMethod: round.winning_method_snapshot,
      confirmedGroups: Object.fromEntries(
        groupStatuses.map((status) => [status.group_id, status.status === 'confirmed']),
      ),
      entries,
    }

    if (!complete) return summary

    const realPlayerCount = countRealPlayers(
      round.play_type_snapshot,
      groupSizesForRound(groupStatuses, teamMembers),
    )
    for (const entry of entries) {
      if (entry.rank === null) continue
      const jokers = jokerPlayersByRound.get(round.id)
      const hasJoker = entry.playerIds.some((playerId) => jokers?.has(playerId))
      const points = pointsForRank(
        round.play_type_snapshot,
        entry.rank,
        realPlayerCount,
        hasJoker,
      )
      for (const playerId of entry.playerIds) {
        totals.set(playerId, roundToTwoDecimals((totals.get(playerId) ?? 0) + points))
      }
    }
    const allroundEntries: AchievementAllroundEntry[] = players.map((player) => ({
      playerIds: [player.id],
      total: totals.get(player.id) ?? 0,
    }))
    return { ...summary, allroundEntries }
  })
}

export async function commentsHavePlayerId(db: D1Database): Promise<boolean> {
  const columns = await all<{ name: string }>(db, 'PRAGMA table_info(comments)')
  return columns.some((column) => column.name === 'player_id')
}

async function buildInput(
  db: D1Database,
  tournament: TournamentRow,
  newCommenterPlayerIds: readonly number[],
): Promise<{
  input: AchievementEvaluationInput
  roundIdByNumber: Map<number, number>
}> {
  const [players, rounds, statuses, teamMembers, results, jokerRows, actions, comments,
    subscriptions, existing] = await Promise.all([
    all<PlayerRow>(
      db,
      `SELECT p.id, p.icon_key, MIN(gt.group_id) AS group_id
         FROM players p
         LEFT JOIN team_members tm ON tm.tournament_id = p.tournament_id AND tm.player_id = p.id
         LEFT JOIN group_teams gt ON gt.tournament_id = tm.tournament_id AND gt.team_id = tm.team_id
        WHERE p.tournament_id = ?
        GROUP BY p.id, p.icon_key ORDER BY p.id`,
      tournament.id,
    ),
    all<RoundRow>(
      db,
      `SELECT id, round_number, play_type_snapshot, measurement_snapshot,
              winning_method_snapshot, target_score, type_settings_snapshot_json,
              round_settings_json, status
         FROM rounds WHERE tournament_id = ? ORDER BY round_number, id`,
      tournament.id,
    ),
    all<RoundGroupRow>(
      db,
      `SELECT round_id, group_id, status FROM round_group_status
        WHERE tournament_id = ? ORDER BY round_id, group_id`,
      tournament.id,
    ),
    all<TeamMemberRow>(
      db,
      `SELECT gt.group_id, t.id AS team_id, tm.player_id, t.is_dummy
         FROM group_teams gt
         JOIN teams t ON t.id = gt.team_id AND t.tournament_id = gt.tournament_id
         LEFT JOIN team_members tm ON tm.team_id = t.id AND tm.tournament_id = t.tournament_id
        WHERE gt.tournament_id = ? ORDER BY gt.group_id, t.id, tm.player_id`,
      tournament.id,
    ),
    all<ResultRow>(
      db,
      `SELECT round_id, group_id, result_kind, player_id, team_id,
              raw_score, raw_time_ms, is_failure
         FROM results WHERE tournament_id = ? ORDER BY round_id, group_id, id`,
      tournament.id,
    ),
    all<JokerRow>(
      db,
      `SELECT round_id, player_id, team_id, assigned_at FROM joker_allocations
        WHERE tournament_id = ? ORDER BY assigned_at, round_id, team_id, player_id`,
      tournament.id,
    ),
    all<PlayerActionRow>(
      db,
      `SELECT player_id, action FROM player_actions
        WHERE tournament_id = ? AND action IN ('claimed','theme','viewed')`,
      tournament.id,
    ),
    commentsHavePlayerId(db).then((hasPlayerId) =>
      hasPlayerId
        ? all<{ player_id: number | null }>(
            db,
            `SELECT DISTINCT player_id FROM comments
              WHERE tournament_id = ? AND player_id IS NOT NULL`,
            tournament.id,
          )
        : Promise.resolve([]),
    ),
    all<{ player_id: number }>(
      db,
      `SELECT DISTINCT player_id FROM push_subscriptions WHERE tournament_id = ?`,
      tournament.id,
    ),
    all<ExistingUnlockRow>(
      db,
      `SELECT player_id, achievement_key FROM player_achievements WHERE tournament_id = ?`,
      tournament.id,
    ),
  ])
  const jokers = makeJokerAllocations(jokerRows)
  const input: AchievementEvaluationInput = {
    players: players.map((player) => ({ id: player.id, groupId: player.group_id ?? -1 })),
    rounds: buildRoundSummaries(rounds, statuses, results, teamMembers, jokers, players),
    jokerAllocations: jokers,
    maxJokers: tournament.max_jokers_per_player,
    existingUnlocks: existing
      .filter((unlock) => isAchievementKey(unlock.achievement_key))
      .map((unlock) => ({
        playerId: unlock.player_id,
        key: unlock.achievement_key as AchievementKey,
      })),
    playerActions: actions.map(({ player_id, action }) => ({ playerId: player_id, action })),
    commenterPlayerIds: [
      ...comments.flatMap(({ player_id }) => player_id === null ? [] : [player_id]),
      ...newCommenterPlayerIds,
    ],
    pushSubscriberPlayerIds: subscriptions.map(({ player_id }) => player_id),
    personalIconPlayerIds: players
      .filter((player) => player.icon_key !== null)
      .map((player) => player.id),
  }
  return {
    input,
    roundIdByNumber: new Map(rounds.map((round) => [round.round_number, round.id])),
  }
}

export async function recomputeAndPersistAchievements(
  db: D1Database,
  tournamentId: number,
  now = new Date().toISOString(),
  newCommenterPlayerIds: readonly number[] = [],
): Promise<AchievementUnlock[]> {
  const tournament = await one<TournamentRow>(
    db,
    `SELECT id, status, max_jokers_per_player FROM tournaments WHERE id = ? LIMIT 1`,
    tournamentId,
  )
  if (!tournament || tournament.status !== 'published') return []

  const { input, roundIdByNumber } = await buildInput(db, tournament, newCommenterPlayerIds)
  const unlocks = evaluateAchievements(input)
  if (unlocks.length === 0) return []

  const statements = unlocks.map((unlock) => {
    const roundId = unlock.triggeringRoundNumber === undefined
      ? null
      : roundIdByNumber.get(unlock.triggeringRoundNumber) ?? null
    return db.prepare(
      `INSERT OR IGNORE INTO player_achievements
         (tournament_id, player_id, achievement_key, round_id, earned_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).bind(tournamentId, unlock.playerId, unlock.key, roundId, now)
  })
  const results = await db.batch(statements)
  if (results.some((result) => !result.success)) {
    throw new Error('Unable to persist achievement unlocks')
  }
  return unlocks
}

export async function recordPlayerAction(
  db: D1Database,
  tournamentId: number,
  playerId: number,
  action: AchievementPlayerAction,
  now = new Date().toISOString(),
): Promise<boolean> {
  const result = await db.prepare(
    `INSERT OR IGNORE INTO player_actions (player_id, tournament_id, action, created_at)
     VALUES (?, ?, ?, ?)`,
  ).bind(playerId, tournamentId, action, now).run()
  if (!result.success) throw new Error('Unable to record player action')
  return (result.meta?.changes ?? 0) > 0
}

export async function readPlayerAchievements(
  db: D1Database,
  tournamentId: number,
  playerId: number,
): Promise<PlayerAchievementRecord[]> {
  const rows = await all<{
    achievement_key: string
    earned_at: string
    round_number: number | null
  }>(
    db,
    `SELECT pa.achievement_key, pa.earned_at, r.round_number
       FROM player_achievements pa
       LEFT JOIN rounds r ON r.id = pa.round_id AND r.tournament_id = pa.tournament_id
      WHERE pa.tournament_id = ? AND pa.player_id = ?
      ORDER BY pa.earned_at, pa.id`,
    tournamentId,
    playerId,
  )
  return rows.flatMap((row) =>
    isAchievementKey(row.achievement_key)
      ? [{
          key: row.achievement_key,
          earnedAt: row.earned_at,
          roundNumber: row.round_number,
        }]
      : [],
  )
}
