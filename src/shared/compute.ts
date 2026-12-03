// Pure derived values computed from a StateSnapshot. Used by the API (standings,
// achievements, push) and by the UI, so both always agree.
import {
  applyPlayingOrder,
  buildRankHistory,
  getNextRound,
  getRoundSortKey,
  pointsForRank,
  rankTotals,
  type NextRoundResult,
  type RankHistoryEntry,
} from './domainRules'
import { ACHIEVEMENT_DEFINITIONS } from './achievements'
import { SETUP_SHORT, type Lang } from './gameTypes'
import type {
  AchievementInfo,
  CeremonyView,
  GroupStatus,
  JokerInfo,
  PlayerInfo,
  ResultInfo,
  RoundGroupInfo,
  RoundInfo,
  StateSnapshot,
  TeamInfo,
} from './model'

/** The parts of the snapshot needed to compute derived values. */
export type ComputeInput = Pick<
  StateSnapshot,
  'tournament' | 'players' | 'teams' | 'groups' | 'rounds' | 'roundGroups' | 'results' | 'jokers'
>

export const DEFAULT_FAILURE_TIME_MS = 900000

// ---------------------------------------------------------------- round basics

export function effectiveSettings(round: Pick<RoundInfo, 'typeSettings' | 'roundSettings'>): Record<string, unknown> {
  return { ...round.typeSettings, ...round.roundSettings }
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}

/** The time stored for "Not achieved" (default 15:00). */
export function failureTimeMs(round: Pick<RoundInfo, 'typeSettings' | 'roundSettings'>): number {
  return positiveInt(effectiveSettings(round).failure_time_ms) ?? DEFAULT_FAILURE_TIME_MS
}

/** The maximum successful time (default 15:00). */
export function capTimeMs(round: Pick<RoundInfo, 'typeSettings' | 'roundSettings'>): number {
  return positiveInt(effectiveSettings(round).max_time_ms) ?? DEFAULT_FAILURE_TIME_MS
}

/** Player-facing title: "One ball (Single - 4P)". */
export function playerRoundTitle(round: Pick<RoundInfo, 'gameTypeName' | 'playType' | 'tableGameSetup'>): string {
  return `${round.gameTypeName} (${round.playType === 'duo' ? 'Duo' : 'Single'} - ${SETUP_SHORT[round.tableGameSetup]})`
}

/** Short TV column name: the "Duo - " prefix is dropped. */
export function shortRoundName(round: Pick<RoundInfo, 'gameTypeName'>): string {
  return round.gameTypeName.replace(/^Duo\s*-\s*/i, '')
}

export function gameTypeDescription(round: Pick<RoundInfo, 'descriptionEn' | 'descriptionNl'>, lang: Lang): string {
  return lang === 'nl' && round.descriptionNl.trim() ? round.descriptionNl : round.descriptionEn
}

export function sortedRounds<T extends Pick<RoundInfo, 'roundNumber' | 'id'>>(rounds: readonly T[]): T[] {
  return [...rounds].sort((a, b) => a.roundNumber - b.roundNumber || a.id - b.id)
}

export function sortedGroups<T extends { sortOrder: number; id: number }>(groups: readonly T[]): T[] {
  return [...groups].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
}

// ---------------------------------------------------------------- lookups

export interface Lookups {
  playerById: Map<number, PlayerInfo>
  teamById: Map<number, TeamInfo>
  teamByPlayer: Map<number, TeamInfo>
  groupByTeam: Map<number, number>
  roundGroup: (roundId: number, groupId: number) => RoundGroupInfo | undefined
  roundGroupsOf: (roundId: number) => RoundGroupInfo[]
  resultsOf: (roundId: number, groupId: number) => ResultInfo[]
  jokersOf: (roundId: number) => JokerInfo[]
  dummyTeam: TeamInfo | undefined
}

const lookupCache = new WeakMap<object, Lookups>()

export function lookups(s: ComputeInput): Lookups {
  const cached = lookupCache.get(s)
  if (cached) return cached
  const playerById = new Map(s.players.map((p) => [p.id, p]))
  const teamById = new Map(s.teams.map((t) => [t.id, t]))
  const teamByPlayer = new Map<number, TeamInfo>()
  for (const team of s.teams) for (const id of team.memberIds) teamByPlayer.set(id, team)
  const groupByTeam = new Map<number, number>()
  for (const group of s.groups) for (const id of group.teamIds) groupByTeam.set(id, group.id)
  const rgMap = new Map<string, RoundGroupInfo>()
  const rgByRound = new Map<number, RoundGroupInfo[]>()
  for (const rg of s.roundGroups) {
    rgMap.set(`${rg.roundId}:${rg.groupId}`, rg)
    const list = rgByRound.get(rg.roundId) ?? []
    list.push(rg)
    rgByRound.set(rg.roundId, list)
  }
  const groupOrder = new Map(sortedGroups(s.groups).map((g, index) => [g.id, index]))
  for (const list of rgByRound.values()) {
    list.sort((a, b) => (groupOrder.get(a.groupId) ?? 0) - (groupOrder.get(b.groupId) ?? 0))
  }
  const resultMap = new Map<string, ResultInfo[]>()
  for (const r of s.results) {
    const key = `${r.roundId}:${r.groupId}`
    const list = resultMap.get(key) ?? []
    list.push(r)
    resultMap.set(key, list)
  }
  const jokerMap = new Map<number, JokerInfo[]>()
  for (const j of s.jokers) {
    const list = jokerMap.get(j.roundId) ?? []
    list.push(j)
    jokerMap.set(j.roundId, list)
  }
  const value: Lookups = {
    playerById,
    teamById,
    teamByPlayer,
    groupByTeam,
    roundGroup: (roundId, groupId) => rgMap.get(`${roundId}:${groupId}`),
    roundGroupsOf: (roundId) => rgByRound.get(roundId) ?? [],
    resultsOf: (roundId, groupId) => resultMap.get(`${roundId}:${groupId}`) ?? [],
    jokersOf: (roundId) => jokerMap.get(roundId) ?? [],
    dummyTeam: s.teams.find((t) => t.isDummy),
  }
  lookupCache.set(s, value)
  return value
}

export function isCompleteRealTeam(team: TeamInfo | undefined): team is TeamInfo {
  return !!team && !team.isDummy && team.memberIds.length === 2
}

export function playerTeam(s: ComputeInput, playerId: number): TeamInfo | undefined {
  return lookups(s).teamByPlayer.get(playerId)
}

export function playerGroupId(s: ComputeInput, playerId: number): number | null {
  const team = playerTeam(s, playerId)
  return team ? lookups(s).groupByTeam.get(team.id) ?? null : null
}

export function teammateOf(s: ComputeInput, playerId: number): PlayerInfo | undefined {
  const team = playerTeam(s, playerId)
  const mateId = team?.memberIds.find((id) => id !== playerId)
  return mateId === undefined ? undefined : lookups(s).playerById.get(mateId)
}

// ---------------------------------------------------------------- participants

export interface Participant {
  kind: 'player' | 'team'
  /** Player id (Single-play) or team id (Duo). */
  id: number
  teamId: number | null
  playerIds: number[]
  groupId: number
}

/**
 * Participants of a group in playing order. A confirmed group's participants are
 * exactly the entities with a result row; otherwise the complete real teams
 * currently assigned to the group (their two players for Single-play).
 */
export function groupParticipants(s: ComputeInput, round: RoundInfo, groupId: number): Participant[] {
  const l = lookups(s)
  const rg = l.roundGroup(round.id, groupId)
  const kind: Participant['kind'] = round.playType === 'duo' ? 'team' : 'player'
  let ids: number[]
  if (rg?.status === 'confirmed') {
    ids = l
      .resultsOf(round.id, groupId)
      .filter((r) => r.kind === kind)
      .map((r) => (kind === 'team' ? r.teamId : r.playerId))
      .filter((id): id is number => id !== null)
  } else {
    const group = s.groups.find((g) => g.id === groupId)
    const teams = (group?.teamIds ?? []).map((id) => l.teamById.get(id)).filter(isCompleteRealTeam)
    ids = kind === 'team' ? teams.map((t) => t.id) : teams.flatMap((t) => t.memberIds)
  }
  const ordered = applyPlayingOrder(ids, rg ? { playingOrder: rg.playingOrder, orderSeed: rg.orderSeed } : null)
  return ordered.map((id) => {
    if (kind === 'team') {
      return { kind, id, teamId: id, playerIds: [...(l.teamById.get(id)?.memberIds ?? [])], groupId }
    }
    return { kind, id, teamId: l.teamByPlayer.get(id)?.id ?? null, playerIds: [id], groupId }
  })
}

export function groupHasDummy(s: ComputeInput, groupId: number): boolean {
  const dummy = lookups(s).dummyTeam
  return !!dummy && s.groups.some((g) => g.id === groupId && g.teamIds.includes(dummy.id))
}

// ---------------------------------------------------------------- round ranking

export interface RoundEntry {
  kind: 'player' | 'team'
  id: number
  teamId: number | null
  playerIds: number[]
  groupId: number
  rawScore: number | null
  rawTimeMs: number | null
  isFailure: boolean
  /** The raw value for this round's measurement (score or time ms). */
  value: number | null
  sortKey: number | null
  /** Rank across all counted entries of the round; null when not counted. */
  rank: number | null
  basePoints: number | null
  points: number | null
  joker: boolean
  /** True when the group is confirmed (and neither the round nor the group is cancelled). */
  counted: boolean
}

export interface DummyEntry {
  groupId: number
  teamId: number
  points: number
  counted: boolean
}

export interface RoundRanking {
  roundId: number
  roundNumber: number
  cancelled: boolean
  /** Number of real players expected (C.2). */
  n: number
  activeGroups: number
  confirmedGroups: number
  inProgressGroups: number
  /** Not cancelled and every non-cancelled group confirmed. */
  allConfirmed: boolean
  provisional: boolean
  /** Not cancelled, ≥1 non-cancelled group, all of them confirmed, and results present. */
  complete: boolean
  /** Counted entries sorted by rank first, then the others. */
  entries: RoundEntry[]
  dummies: DummyEntry[]
  /** Show scores in millions ("Score (M)"). */
  millions: boolean
  /** Latest confirmation time of the round's groups. */
  lastConfirmedAt: string | null
}

function hasJoker(s: ComputeInput, round: RoundInfo, kind: 'player' | 'team', id: number): boolean {
  const jokers = lookups(s).jokersOf(round.id)
  if (kind === 'player') return jokers.some((j) => j.playerId === id)
  const members = lookups(s).teamById.get(id)?.memberIds ?? []
  return jokers.some((j) => j.teamId === id || (j.teamId !== null && members.includes(j.playerId)))
}

export function rankRound(s: ComputeInput, round: RoundInfo): RoundRanking {
  const l = lookups(s)
  const cancelled = round.status === 'cancelled'
  const statuses = l.roundGroupsOf(round.id)
  const active = statuses.filter((rg) => rg.status !== 'cancelled')
  const confirmed = active.filter((rg) => rg.status === 'confirmed')
  const failure = failureTimeMs(round)
  const kind: 'player' | 'team' = round.playType === 'duo' ? 'team' : 'player'

  // N: complete real teams in all non-cancelled groups.
  let completeTeams = 0
  for (const rg of active) {
    const group = s.groups.find((g) => g.id === rg.groupId)
    completeTeams += (group?.teamIds ?? []).filter((id) => isCompleteRealTeam(l.teamById.get(id))).length
  }
  const n = completeTeams * 2

  const entries: RoundEntry[] = []
  for (const rg of statuses) {
    const groupCounted = !cancelled && rg.status === 'confirmed'
    for (const r of l.resultsOf(round.id, rg.groupId)) {
      if (r.kind !== kind) continue
      const id = kind === 'team' ? r.teamId : r.playerId
      if (id === null) continue
      const rawTimeMs = round.measurement === 'time' ? r.rawTimeMs ?? (r.isFailure ? failure : null) : null
      const value = round.measurement === 'time' ? rawTimeMs : r.rawScore
      entries.push({
        kind,
        id,
        teamId: kind === 'team' ? id : l.teamByPlayer.get(id)?.id ?? null,
        playerIds: kind === 'team' ? [...(l.teamById.get(id)?.memberIds ?? [])] : [id],
        groupId: rg.groupId,
        rawScore: r.rawScore,
        rawTimeMs,
        isFailure: r.isFailure,
        value,
        sortKey: getRoundSortKey(
          { scoreKind: round.measurement, winningMethod: round.winningMethod, targetScore: round.targetScore },
          { rawScore: r.rawScore, rawTimeMs },
        ),
        rank: null,
        basePoints: null,
        points: null,
        joker: hasJoker(s, round, kind, id),
        counted: groupCounted,
      })
    }
  }
  const ranked = entries.filter((e) => e.counted && e.sortKey !== null)
  for (const entry of ranked) {
    entry.rank = 1 + ranked.filter((other) => (other.sortKey as number) < (entry.sortKey as number)).length
    entry.basePoints = pointsForRank(round.playType, entry.rank, n)
    entry.points = pointsForRank(round.playType, entry.rank, n, entry.joker)
  }
  entries.sort((a, b) => {
    if (a.rank !== null && b.rank !== null) return a.rank - b.rank || a.id - b.id
    if (a.rank !== null) return -1
    if (b.rank !== null) return 1
    return (a.sortKey ?? Infinity) - (b.sortKey ?? Infinity) || a.id - b.id
  })

  const dummies: DummyEntry[] = []
  const dummy = l.dummyTeam
  if (dummy) {
    for (const rg of statuses) {
      const group = s.groups.find((g) => g.id === rg.groupId)
      if (!group?.teamIds.includes(dummy.id)) continue
      const counted = !cancelled && rg.status === 'confirmed'
      dummies.push({ groupId: rg.groupId, teamId: dummy.id, points: counted ? 2 : 0, counted })
    }
  }

  const allConfirmed = !cancelled && active.length > 0 && confirmed.length === active.length
  const complete = allConfirmed && ranked.length > 0
  const scores = ranked.map((e) => e.rawScore).filter((v): v is number => v !== null)
  const millions =
    round.measurement === 'score' && allConfirmed && scores.length > 0 && Math.min(...scores) >= 1_000_000
  const confirmedTimes = confirmed.map((rg) => rg.confirmedAt).filter((v): v is string => !!v).sort()

  return {
    roundId: round.id,
    roundNumber: round.roundNumber,
    cancelled,
    n,
    activeGroups: active.length,
    confirmedGroups: confirmed.length,
    inProgressGroups: active.filter((rg) => rg.status === 'in_progress').length,
    allConfirmed,
    provisional: !cancelled && !allConfirmed,
    complete,
    entries,
    dummies,
    millions,
    lastConfirmedAt: confirmedTimes.at(-1) ?? null,
  }
}

// ---------------------------------------------------------------- standings

export interface StandingCell {
  points: number
  joker: boolean
  rank: number | null
  /** Raw result for display (team result for Duo rounds in player views). */
  value: number | null
  isFailure: boolean
}

export interface StandingRow {
  /** Stable key: "p12", "t4" or "dummy". */
  key: string
  kind: 'player' | 'team' | 'dummy'
  id: number
  name: string
  iconKey: string | null
  teamId: number | null
  rank: number | null
  total: number
  jokersUsed: number
  /** Keyed by round id. */
  cells: Record<number, StandingCell>
}

export interface Standings {
  allround: StandingRow[]
  bestSingle: StandingRow[]
  bestTeam: StandingRow[]
}

export const EMPTY_STANDINGS: Standings = { allround: [], bestSingle: [], bestTeam: [] }

function finishRows(rows: StandingRow[]): StandingRow[] {
  const ranked = rankTotals(rows.map((row, index) => ({ id: index, total: row.total, isDummy: row.kind === 'dummy' })))
  for (const item of ranked) {
    rows[item.entry.id].total = item.roundedTotal
    rows[item.entry.id].rank = item.rank
  }
  return rows.sort((a, b) => {
    if (a.kind === 'dummy') return 1
    if (b.kind === 'dummy') return -1
    return (a.rank ?? 0) - (b.rank ?? 0) || a.name.localeCompare(b.name)
  })
}

function addCell(row: StandingRow, roundId: number, entry: RoundEntry) {
  const points = entry.points ?? 0
  row.cells[roundId] = {
    points,
    joker: entry.joker,
    rank: entry.rank,
    value: entry.value,
    isFailure: entry.isFailure,
  }
  row.total += points
}

export function computeStandings(s: ComputeInput, rankings: readonly RoundRanking[]): Standings {
  const l = lookups(s)
  const roundById = new Map(s.rounds.map((r) => [r.id, r]))
  const playerRow = (p: PlayerInfo): StandingRow => ({
    key: `p${p.id}`,
    kind: 'player',
    id: p.id,
    name: p.name,
    iconKey: p.iconKey ?? l.teamByPlayer.get(p.id)?.iconKey ?? null,
    teamId: l.teamByPlayer.get(p.id)?.id ?? null,
    rank: null,
    total: 0,
    jokersUsed: 0,
    cells: {},
  })
  const allround = new Map(s.players.map((p) => [p.id, playerRow(p)]))
  const single = new Map(s.players.map((p) => [p.id, playerRow(p)]))
  const realTeams = s.teams.filter((t) => !t.isDummy)
  const teams = new Map(
    realTeams.map((t) => [
      t.id,
      {
        key: `t${t.id}`,
        kind: 'team',
        id: t.id,
        name: t.name,
        iconKey: t.iconKey,
        teamId: t.id,
        rank: null,
        total: 0,
        jokersUsed: 0,
        cells: {},
      } as StandingRow,
    ]),
  )
  const dummyTeam = l.dummyTeam
  const dummyRow = (): StandingRow | null =>
    dummyTeam
      ? {
          key: 'dummy',
          kind: 'dummy',
          id: dummyTeam.id,
          name: dummyTeam.name,
          iconKey: dummyTeam.iconKey,
          teamId: dummyTeam.id,
          rank: null,
          total: 0,
          jokersUsed: 0,
          cells: {},
        }
      : null
  const dummyAll = dummyRow()
  const dummyTeamRow = dummyRow()

  for (const ranking of rankings) {
    const round = roundById.get(ranking.roundId)
    if (!round || ranking.cancelled) continue
    for (const entry of ranking.entries) {
      if (!entry.counted || entry.rank === null) continue
      if (entry.kind === 'player') {
        const a = allround.get(entry.id)
        const b = single.get(entry.id)
        if (a) addCell(a, round.id, entry)
        if (b) addCell(b, round.id, entry)
      } else {
        const t = teams.get(entry.id)
        if (t) addCell(t, round.id, entry)
        for (const playerId of entry.playerIds) {
          const a = allround.get(playerId)
          if (a) addCell(a, round.id, entry)
        }
      }
    }
    for (const dummy of ranking.dummies) {
      if (!dummy.counted) continue
      for (const row of [dummyAll, dummyTeamRow]) {
        if (!row) continue
        row.cells[round.id] = { points: 2, joker: false, rank: null, value: null, isFailure: false }
        row.total += 2
      }
    }
  }

  // Jokers used.
  for (const joker of s.jokers) {
    const round = roundById.get(joker.roundId)
    const a = allround.get(joker.playerId)
    if (a) a.jokersUsed += 1
    if (round?.playType === 'single') {
      const b = single.get(joker.playerId)
      if (b) b.jokersUsed += 1
    }
  }
  for (const team of realTeams) {
    const row = teams.get(team.id)
    if (!row) continue
    const rounds = new Set(
      s.jokers.filter((j) => j.teamId === team.id).map((j) => j.roundId),
    )
    row.jokersUsed = rounds.size
  }

  const allroundRows = [...allround.values()]
  if (dummyAll) allroundRows.push(dummyAll)
  const teamRows = [...teams.values()]
  if (dummyTeamRow) teamRows.push(dummyTeamRow)
  return {
    allround: finishRows(allroundRows),
    bestSingle: finishRows([...single.values()]),
    bestTeam: finishRows(teamRows),
  }
}

export interface Computed {
  rankings: RoundRanking[]
  rankingById: Map<number, RoundRanking>
  standings: Standings
}

/** Ranks every round (in round order) and builds the three standings. */
export function computeAll(s: ComputeInput): Computed {
  const rankings = sortedRounds(s.rounds).map((round) => rankRound(s, round))
  return {
    rankings,
    rankingById: new Map(rankings.map((r) => [r.roundId, r])),
    standings: computeStandings(s, rankings),
  }
}

// ---------------------------------------------------------------- rank history

/** Each player's Allround rank after every complete round (round-number order). */
export function allroundRankHistory(s: ComputeInput, rankings: readonly RoundRanking[]): RankHistoryEntry[] {
  return buildRankHistory(
    rankings
      .filter((r) => r.complete)
      .map((r) => {
        const pointsByPlayer: Record<number, number> = {}
        for (const entry of r.entries) {
          if (!entry.counted || entry.points === null) continue
          for (const id of entry.playerIds) pointsByPlayer[id] = (pointsByPlayer[id] ?? 0) + entry.points
        }
        return { roundId: r.roundId, roundNumber: r.roundNumber, complete: true, pointsByPlayer }
      }),
    s.players.map((p) => p.id),
  )
}

// ---------------------------------------------------------------- spotlight

export interface SpotlightClimber {
  playerId: number
  before: number
  now: number
  gain: number
}

export interface Spotlight {
  round: RoundInfo
  ranking: RoundRanking
  /** Entries with the most points in the round (ties: all of them). */
  top: RoundEntry[]
  climbers: SpotlightClimber[]
}

/** The complete round whose groups were confirmed last (max confirmed_at; round number breaks ties). */
export function spotlightRound(_s: ComputeInput, rankings: readonly RoundRanking[]): RoundRanking | null {
  let best: RoundRanking | null = null
  for (const r of rankings) {
    if (!r.complete || !r.lastConfirmedAt) continue
    if (
      !best ||
      r.lastConfirmedAt > (best.lastConfirmedAt ?? '') ||
      (r.lastConfirmedAt === best.lastConfirmedAt && r.roundNumber > best.roundNumber)
    ) {
      best = r
    }
  }
  return best
}

export function computeSpotlight(s: ComputeInput, computed: Computed): Spotlight | null {
  const ranking = spotlightRound(s, computed.rankings)
  if (!ranking) return null
  const round = s.rounds.find((r) => r.id === ranking.roundId)
  if (!round) return null
  const counted = ranking.entries.filter((e) => e.counted && e.points !== null)
  const max = Math.max(...counted.map((e) => e.points as number))
  const top = counted.filter((e) => e.points === max)

  const roundPoints = new Map<number, number>()
  for (const entry of counted) {
    for (const id of entry.playerIds) roundPoints.set(id, (roundPoints.get(id) ?? 0) + (entry.points as number))
  }
  const players = computed.standings.allround.filter((row) => row.kind === 'player')
  const before = rankTotals(
    players.map((row) => ({ id: row.id, total: row.total - (roundPoints.get(row.id) ?? 0) })),
  )
  const beforeRank = new Map(before.map((item) => [item.entry.id, item.rank as number]))
  const gains = players
    .map((row) => ({
      playerId: row.id,
      before: beforeRank.get(row.id) ?? 0,
      now: row.rank ?? 0,
      gain: (beforeRank.get(row.id) ?? 0) - (row.rank ?? 0),
    }))
    .filter((g) => g.gain >= 1)
  const best = Math.max(0, ...gains.map((g) => g.gain))
  return { round, ranking, top, climbers: gains.filter((g) => g.gain === best && best >= 1) }
}

/** Player ids shown on the Spotlight (Player/Team of the round and Climber of the round). */
export function spotlightPlayerIds(spotlight: Spotlight | null): number[] {
  if (!spotlight) return []
  const ids = new Set<number>()
  for (const entry of spotlight.top) for (const id of entry.playerIds) ids.add(id)
  for (const climber of spotlight.climbers) ids.add(climber.playerId)
  return [...ids]
}

const RARITY_POINTS: Record<string, number> = { Common: 1, Uncommon: 2, Rare: 3, 'Very rare': 4 }
const RARITY_BY_KEY = new Map<string, string>(ACHIEVEMENT_DEFINITIONS.map((a) => [a.key, a.rarity]))

export function achievementRarity(key: string): string | undefined {
  return RARITY_BY_KEY.get(key)
}

/** The most recent Rare / Very rare unlocks, newest first. */
export function recentRareUnlocks(achievements: readonly AchievementInfo[], limit = 6): AchievementInfo[] {
  return achievements
    .filter((a) => {
      const rarity = RARITY_BY_KEY.get(a.key)
      return rarity === 'Rare' || rarity === 'Very rare'
    })
    .sort((a, b) => (a.earnedAt < b.earnedAt ? 1 : a.earnedAt > b.earnedAt ? -1 : 0))
    .slice(0, limit)
}

// ---------------------------------------------------------------- podium

export interface PodiumEntry {
  key: string
  name: string
  iconKey: string | null
  /** Team member names (teams only). */
  members: string[]
  /** Points, or the achievement count. */
  value: number
}

export interface PodiumPlace {
  /** 1, 2 or 3. */
  place: 1 | 2 | 3
  entries: PodiumEntry[]
}

export interface PodiumPage {
  view: CeremonyView
  /** Always three places in reveal order is 3 → 2 → 1; a place may be empty (skipped). */
  places: PodiumPlace[]
}

function placesFrom(items: { rank: number; entry: PodiumEntry }[]): PodiumPlace[] {
  return ([1, 2, 3] as const).map((place) => ({
    place,
    entries: items.filter((item) => item.rank === place).map((item) => item.entry),
  }))
}

export function podiumPage(
  s: ComputeInput & Pick<StateSnapshot, 'achievements'>,
  standings: Standings,
  view: CeremonyView,
): PodiumPage {
  const l = lookups(s)
  if (view === 'achievements') {
    const stats = new Map<number, { count: number; rarity: number }>()
    for (const a of s.achievements) {
      if (!l.playerById.has(a.playerId) || !RARITY_BY_KEY.has(a.key)) continue
      const current = stats.get(a.playerId) ?? { count: 0, rarity: 0 }
      current.count += 1
      current.rarity += RARITY_POINTS[RARITY_BY_KEY.get(a.key) ?? 'Common'] ?? 1
      stats.set(a.playerId, current)
    }
    const items = [...stats.entries()].filter(([, v]) => v.count > 0)
    const ranked = items.map(([playerId, v]) => ({
      rank:
        1 +
        items.filter(([, o]) => o.count > v.count || (o.count === v.count && o.rarity > v.rarity)).length,
      entry: {
        key: `p${playerId}`,
        name: l.playerById.get(playerId)?.name ?? '',
        iconKey: l.playerById.get(playerId)?.iconKey ?? l.teamByPlayer.get(playerId)?.iconKey ?? null,
        members: [],
        value: v.count,
      },
    }))
    return { view, places: placesFrom(ranked) }
  }
  const rows =
    view === 'allround' ? standings.allround : view === 'best_team' ? standings.bestTeam : standings.bestSingle
  const ranked = rows
    .filter((row) => row.kind !== 'dummy' && row.rank !== null && row.total > 0)
    .map((row) => ({
      rank: row.rank as number,
      entry: {
        key: row.key,
        name: row.name,
        iconKey: row.iconKey,
        members:
          row.kind === 'team'
            ? (l.teamById.get(row.id)?.memberIds ?? []).map((id) => l.playerById.get(id)?.name ?? '')
            : [],
        value: row.total,
      },
    }))
  return { view, places: placesFrom(ranked) }
}

// ---------------------------------------------------------------- jokers

export type JokerBlockReason =
  | 'cancelled'
  | 'not_allowed'
  | 'started'
  | 'need_team'

/** Unplayed: the player's group is not_started; without a group, every group of the round must be not_started. */
export function roundUnplayedFor(s: ComputeInput, playerId: number, roundId: number): boolean {
  const l = lookups(s)
  const groupId = playerGroupId(s, playerId)
  if (groupId !== null) {
    const rg = l.roundGroup(roundId, groupId)
    return !rg || rg.status === 'not_started'
  }
  return l.roundGroupsOf(roundId).every((rg) => rg.status === 'not_started')
}

/** Why a player can't (de)allocate a Joker on a round, or null when allowed. */
export function jokerBlockReason(s: ComputeInput, playerId: number, round: RoundInfo): JokerBlockReason | null {
  if (round.status === 'cancelled') return 'cancelled'
  if (!round.jokerEligible) return 'not_allowed'
  if (!roundUnplayedFor(s, playerId, round.id)) return 'started'
  if (round.playType === 'duo' && !isCompleteRealTeam(playerTeam(s, playerId))) return 'need_team'
  return null
}

export function playerJokerRounds(s: ComputeInput, playerId: number): number[] {
  return s.jokers.filter((j) => j.playerId === playerId).map((j) => j.roundId)
}

// ---------------------------------------------------------------- next round

export function groupStatus(s: ComputeInput, roundId: number, groupId: number): GroupStatus {
  return lookups(s).roundGroup(roundId, groupId)?.status ?? 'not_started'
}

/** "Next for you" for a group (16.1), using the shared getNextRound rule. */
export function nextRoundForGroup(
  s: ComputeInput,
  groupId: number | null,
  reservedRoundIds: ReadonlySet<number> = new Set(),
): NextRoundResult {
  const states: { groupId: number; roundId: number; status: GroupStatus }[] = s.roundGroups.map((rg) => ({
    groupId: rg.groupId,
    roundId: rg.roundId,
    status: rg.status,
  }))
  // A round reserved for another waiting group in the same push pass counts as busy.
  for (const roundId of reservedRoundIds) states.push({ groupId: -1, roundId, status: 'in_progress' })
  return getNextRound(
    groupId,
    s.groups.map((g) => ({ id: g.id, sortOrder: g.sortOrder })),
    s.rounds.map((r) => ({ id: r.id, roundNumber: r.roundNumber, cancelled: r.status === 'cancelled' })),
    states,
  )
}

// ---------------------------------------------------------------- progress

export interface Progress {
  confirmed: number
  inProgress: number
  total: number
}

/** Group results over active rounds and non-cancelled groups. */
export function tournamentProgress(s: ComputeInput): Progress {
  const active = new Set(s.rounds.filter((r) => r.status === 'active').map((r) => r.id))
  const relevant = s.roundGroups.filter((rg) => active.has(rg.roundId) && rg.status !== 'cancelled')
  return {
    confirmed: relevant.filter((rg) => rg.status === 'confirmed').length,
    inProgress: relevant.filter((rg) => rg.status === 'in_progress').length,
    total: relevant.length,
  }
}
