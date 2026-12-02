import {
  dummyPointsForRound,
  pointsForRank,
  rankResultsBySortKey,
  rankTotals,
  type RoundResultValue,
  type RoundSortDefinition,
  type TotalEntry,
} from '../shared/domainRules'
import { getFailureTimeMs, resolveStoredFailureTime } from './gameplayRules'
import type { D1Database } from './types'

interface PlayerRow {
  id: number
  name: string
  icon_key: string | null
}

interface TeamRow {
  id: number
  name: string
  icon_key: string
  is_dummy: number
}

interface MemberRow {
  team_id: number
  player_id: number
}

interface RoundRow extends RoundSortDefinition {
  id: number
  play_type_snapshot: 'single' | 'duo'
  measurement_snapshot: 'score' | 'time'
  winning_method_snapshot: 'highest' | 'lowest' | 'closest'
  status: 'active' | 'cancelled'
  target_score: number | null
  type_settings_snapshot_json: string
  round_settings_json: string
}

interface RoundGroupRow {
  round_id: number
  group_id: number
  status: string
}

interface GroupTeamRow {
  group_id: number
  team_id: number
  is_dummy: number
  member_count: number
}

interface ResultRow extends RoundResultValue {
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
}

interface StandingEntry extends TotalEntry {
  name: string
  iconKey: string | null
}

async function all<T>(db: D1Database, sql: string, ...values: unknown[]): Promise<T[]> {
  const result = await db.prepare(sql).bind(...values).all<T>()
  if (!result.success) throw new Error('Unable to calculate standings')
  return result.results ?? []
}

function sortedStandings(entries: StandingEntry[]) {
  return rankTotals(entries)
    .map(({ entry, roundedTotal, rank }) => ({
      id: entry.id,
      name: entry.name,
      iconKey: entry.iconKey,
      rank,
      points: roundedTotal,
      ...(entry.isDummy ? { isDummy: true } : {}),
    }))
    .sort((left, right) => {
      if (left.isDummy) return 1
      if (right.isDummy) return -1
      return (left.rank ?? Number.MAX_SAFE_INTEGER) - (right.rank ?? Number.MAX_SAFE_INTEGER)
    })
}

export async function buildStandings(db: D1Database, tournamentId: number) {
  const [players, teams, members, rounds, roundGroups, groupTeams, results, jokers] =
    await Promise.all([
      all<PlayerRow>(
        db,
        'SELECT id, name, icon_key FROM players WHERE tournament_id = ? ORDER BY id',
        tournamentId,
      ),
      all<TeamRow>(
        db,
        'SELECT id, team_name AS name, icon_key, is_dummy FROM teams WHERE tournament_id = ? ORDER BY id',
        tournamentId,
      ),
      all<MemberRow>(
        db,
        'SELECT team_id, player_id FROM team_members WHERE tournament_id = ? ORDER BY team_id, member_slot',
        tournamentId,
      ),
      all<RoundRow>(
        db,
        `SELECT id, play_type_snapshot, measurement_snapshot AS scoreKind,
                winning_method_snapshot AS winningMethod, target_score AS targetScore,
                measurement_snapshot, winning_method_snapshot, status, target_score,
                type_settings_snapshot_json, round_settings_json
           FROM rounds
          WHERE tournament_id = ?
          ORDER BY round_number, id`,
        tournamentId,
      ),
      all<RoundGroupRow>(
        db,
        'SELECT round_id, group_id, status FROM round_group_status WHERE tournament_id = ?',
        tournamentId,
      ),
      all<GroupTeamRow>(
        db,
        `SELECT gt.group_id, t.id AS team_id, t.is_dummy,
                COUNT(tm.player_id) AS member_count
           FROM group_teams gt
           JOIN teams t ON t.id = gt.team_id
           LEFT JOIN team_members tm ON tm.team_id = t.id
          WHERE gt.tournament_id = ?
          GROUP BY gt.group_id, t.id, t.is_dummy`,
        tournamentId,
      ),
      all<ResultRow>(
        db,
        `SELECT round_id, group_id, result_kind, player_id, team_id, raw_score, raw_time_ms,
                is_failure
           FROM results
          WHERE tournament_id = ?`,
        tournamentId,
      ),
      all<JokerRow>(
        db,
        'SELECT round_id, player_id, team_id FROM joker_allocations WHERE tournament_id = ?',
        tournamentId,
      ),
    ])

  const membersByTeam = new Map<number, number[]>()
  for (const member of members) {
    const ids = membersByTeam.get(member.team_id) ?? []
    ids.push(member.player_id)
    membersByTeam.set(member.team_id, ids)
  }
  const realTeamsByGroup = new Map<number, number[]>()
  const dummyTeamsByGroup = new Set<number>()
  for (const row of groupTeams) {
    if (row.is_dummy) {
      dummyTeamsByGroup.add(row.group_id)
    } else if (row.member_count === 2) {
      const ids = realTeamsByGroup.get(row.group_id) ?? []
      ids.push(row.team_id)
      realTeamsByGroup.set(row.group_id, ids)
    }
  }

  const groupsByRound = new Map<number, RoundGroupRow[]>()
  for (const group of roundGroups) {
    const rows = groupsByRound.get(group.round_id) ?? []
    rows.push(group)
    groupsByRound.set(group.round_id, rows)
  }
  const resultGroups = new Map<number, Set<number>>()
  for (const resultGroup of roundGroups) {
    if (resultGroup.status !== 'confirmed') continue
    const groups = resultGroups.get(resultGroup.round_id) ?? new Set<number>()
    groups.add(resultGroup.group_id)
    resultGroups.set(resultGroup.round_id, groups)
  }
  const failureTimesByRound = new Map(
    rounds.map((round) => [
      round.id,
      getFailureTimeMs(round.type_settings_snapshot_json, round.round_settings_json),
    ]),
  )
  const resultsByRound = new Map<number, ResultRow[]>()
  for (const result of results) {
    const confirmed = resultGroups.get(result.round_id)
    if (!confirmed?.has(result.group_id)) continue
    const rows = resultsByRound.get(result.round_id) ?? []
    rows.push({
      ...result,
      rawScore: result.raw_score,
      rawTimeMs: resolveStoredFailureTime(
        Boolean(result.is_failure),
        result.raw_time_ms,
        failureTimesByRound.get(result.round_id) ?? null,
      ),
    })
    resultsByRound.set(result.round_id, rows)
  }
  const jokerPlayers = new Set(jokers.map((row) => `${row.round_id}:${row.player_id}`))
  const jokerTeams = new Set(
    jokers
      .filter((row) => row.team_id !== null)
      .map((row) => `${row.round_id}:${row.team_id}`),
  )

  const allroundTotals = new Map<number, number>(players.map((player) => [player.id, 0]))
  const singleTotals = new Map<number, number>(players.map((player) => [player.id, 0]))
  const teamTotals = new Map<number, number>(teams.map((team) => [team.id, 0]))
  const dummyTeam = teams.find((team) => team.is_dummy === 1)

  for (const round of rounds) {
    if (round.status === 'cancelled') continue
    const currentGroups = groupsByRound.get(round.id) ?? []
    const activeGroups = currentGroups.filter((group) => group.status !== 'cancelled')
    const participantCount = activeGroups.reduce(
      (count, group) => count + (realTeamsByGroup.get(group.group_id)?.length ?? 0) * 2,
      0,
    )
    const confirmedGroups = resultGroups.get(round.id) ?? new Set<number>()

    for (const group of activeGroups) {
      if (group.status === 'confirmed' && dummyTeam && dummyTeamsByGroup.has(group.group_id)) {
        const points = dummyPointsForRound(true, false)
        teamTotals.set(dummyTeam.id, (teamTotals.get(dummyTeam.id) ?? 0) + points)
      }
    }

    const definition: RoundSortDefinition = {
      scoreKind: round.measurement_snapshot,
      winningMethod: round.winning_method_snapshot,
      targetScore: round.target_score,
    }
    const candidates = (resultsByRound.get(round.id) ?? []).filter((row) => {
      if (!confirmedGroups.has(row.group_id)) return false
      return round.measurement_snapshot === 'time'
        ? row.rawTimeMs !== null
        : row.raw_score !== null
    })
    const ranked = rankResultsBySortKey(definition, candidates)
    for (const item of ranked) {
      if (item.rank === null) continue
      const result = item.result
      if (round.play_type_snapshot === 'single' && result.result_kind === 'player') {
        if (result.player_id === null) continue
        const isJoker = jokerPlayers.has(`${round.id}:${result.player_id}`)
        const points = pointsForRank('single', item.rank, participantCount, isJoker)
        singleTotals.set(
          result.player_id,
          (singleTotals.get(result.player_id) ?? 0) + points,
        )
        allroundTotals.set(
          result.player_id,
          (allroundTotals.get(result.player_id) ?? 0) + points,
        )
      } else if (round.play_type_snapshot === 'duo' && result.result_kind === 'team') {
        if (result.team_id === null) continue
        const joker = jokerTeams.has(`${round.id}:${result.team_id}`)
        const points = pointsForRank('duo', item.rank, participantCount, joker)
        teamTotals.set(result.team_id, (teamTotals.get(result.team_id) ?? 0) + points)
        for (const playerId of membersByTeam.get(result.team_id) ?? []) {
          allroundTotals.set(
            playerId,
            (allroundTotals.get(playerId) ?? 0) + points,
          )
        }
      }
    }
  }

  const allroundEntries: StandingEntry[] = players.map((player) => ({
    id: player.id,
    name: player.name,
    iconKey: player.icon_key,
    total: allroundTotals.get(player.id) ?? 0,
  }))
  const singleEntries: StandingEntry[] = players.map((player) => ({
    id: player.id,
    name: player.name,
    iconKey: player.icon_key,
    total: singleTotals.get(player.id) ?? 0,
  }))
  const teamEntries: StandingEntry[] = teams.map((team) => ({
    id: team.id,
    name: team.name,
    iconKey: team.icon_key,
    total: teamTotals.get(team.id) ?? 0,
    ...(team.is_dummy ? { isDummy: true } : {}),
  }))
  if (dummyTeam) {
    allroundEntries.push({
      id: -dummyTeam.id,
      name: dummyTeam.name,
      iconKey: dummyTeam.icon_key,
      total: teamTotals.get(dummyTeam.id) ?? 0,
      isDummy: true,
    })
  }

  return {
    allround: sortedStandings(allroundEntries),
    bestSingle: sortedStandings(singleEntries),
    bestTeam: sortedStandings(teamEntries),
  }
}
