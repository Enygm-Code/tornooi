import { describe, expect, it } from 'vitest'
import { ACHIEVEMENT_DEFINITIONS } from './achievements'
import {
  allroundRankHistory,
  computeAll,
  computeSpotlight,
  jokerBlockReason,
  nextRoundForGroup,
  podiumPage,
  rankRound,
  tournamentProgress,
  type ComputeInput,
} from './compute'
import type { AchievementInfo, GroupStatus, ResultInfo, RoundGroupInfo, RoundInfo, StateSnapshot } from './model'

type Fixture = ComputeInput & Pick<StateSnapshot, 'achievements'>

function round(id: number, overrides: Partial<RoundInfo> = {}): RoundInfo {
  return {
    id,
    roundNumber: id,
    gameTypeId: 1,
    gameTypeName: 'One ball',
    descriptionEn: '',
    descriptionNl: '',
    ruleKind: 'one_ball',
    tableId: 1,
    tableName: 'Table',
    playType: 'single',
    tableGameSetup: 'four_player',
    measurement: 'score',
    winningMethod: 'highest',
    extraBallRule: 'play',
    targetScore: null,
    typeSettings: {},
    roundSettings: {},
    notes: '',
    jokerEligible: true,
    status: 'active',
    createdAt: '2026-12-01T09:00:00.000Z',
    ...overrides,
  }
}

function rg(roundId: number, groupId: number, status: GroupStatus, confirmedAt: string | null = null): RoundGroupInfo {
  return { roundId, groupId, status, playingOrder: [], orderSeed: 1, confirmedAt }
}

function playerResult(roundId: number, groupId: number, playerId: number, rawScore: number): ResultInfo {
  return { roundId, groupId, kind: 'player', playerId, teamId: null, rawScore, rawTimeMs: null, isFailure: false, notes: null }
}

function teamResult(roundId: number, groupId: number, teamId: number, rawScore: number): ResultInfo {
  return { roundId, groupId, kind: 'team', playerId: null, teamId, rawScore, rawTimeMs: null, isFailure: false, notes: null }
}

/**
 * Players 1–6 in teams 10 (1,2), 11 (3,4), 12 (5,6); player 7 has no team.
 * Group 100 = teams 10 + 11, group 101 = team 12 + the Dummies (99).
 * Round 1 Single and round 2 Duo are complete; round 3 (Duo) is unplayed,
 * round 4 is cancelled, round 5 has no Jokers and group 101 is playing it.
 */
function fixture(): Fixture {
  const rounds = [
    round(1),
    round(2, { playType: 'duo', gameTypeName: 'Duo - Switch', tableGameSetup: 'two_player' }),
    round(3, { playType: 'duo' }),
    round(4, { status: 'cancelled' }),
    round(5, { jokerEligible: false }),
  ]
  const roundGroups: RoundGroupInfo[] = [
    rg(1, 100, 'confirmed', '2026-12-01T10:00:00.000Z'),
    rg(1, 101, 'confirmed', '2026-12-01T10:05:00.000Z'),
    rg(2, 100, 'confirmed', '2026-12-01T11:00:00.000Z'),
    rg(2, 101, 'confirmed', '2026-12-01T10:30:00.000Z'),
    rg(3, 100, 'not_started'),
    rg(3, 101, 'not_started'),
    rg(4, 100, 'not_started'),
    rg(4, 101, 'not_started'),
    rg(5, 100, 'not_started'),
    rg(5, 101, 'in_progress'),
  ]
  return {
    tournament: null,
    players: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, name: `P${id}`, iconKey: null })),
    teams: [
      { id: 10, name: 'Team 10', colorHex: '#f00', iconKey: 'fire', isDummy: false, memberIds: [1, 2] },
      { id: 11, name: 'Team 11', colorHex: '#0f0', iconKey: 'star', isDummy: false, memberIds: [3, 4] },
      { id: 12, name: 'Team 12', colorHex: '#00f', iconKey: 'moon', isDummy: false, memberIds: [5, 6] },
      { id: 99, name: 'The Dummies', colorHex: '#999', iconKey: 'ghost', isDummy: true, memberIds: [] },
    ],
    groups: [
      { id: 100, name: 'Group A', sortOrder: 0, teamIds: [10, 11] },
      { id: 101, name: 'Group B', sortOrder: 1, teamIds: [12, 99] },
    ],
    rounds,
    roundGroups,
    results: [
      playerResult(1, 100, 1, 400),
      playerResult(1, 100, 2, 300),
      playerResult(1, 100, 3, 300),
      playerResult(1, 100, 4, 100),
      playerResult(1, 101, 5, 50),
      playerResult(1, 101, 6, 500),
      teamResult(2, 100, 10, 1000),
      teamResult(2, 100, 11, 2000),
      teamResult(2, 101, 12, 500),
    ],
    jokers: [
      { roundId: 1, playerId: 1, teamId: null, assignedAt: '' },
      { roundId: 2, playerId: 1, teamId: 10, assignedAt: '' },
      { roundId: 2, playerId: 2, teamId: 10, assignedAt: '' },
    ],
    achievements: [],
  }
}

const byId = <T extends { id: number }>(list: readonly T[], id: number) => list.find((x) => x.id === id)!

describe('rankRound (C.2 scoring)', () => {
  it('Single-play: N = 2 × complete real teams, competition ranking, Joker ×1.5', () => {
    const s = fixture()
    const r = rankRound(s, s.rounds[0])
    expect(r.n).toBe(6)
    const entries = r.entries.map((e) => [e.id, e.rank, e.points])
    // p6 500 → 1; p1 400 → 2 (Joker: 5 × 1.5); p2/p3 tie at 3; p4 5; p5 6.
    expect(entries).toEqual([
      [6, 1, 6],
      [1, 2, 7.5],
      [2, 3, 4],
      [3, 3, 4],
      [4, 5, 2],
      [5, 6, 1],
    ])
    expect(byId(r.entries, 1).basePoints).toBe(5)
    expect(byId(r.entries, 1).joker).toBe(true)
    expect(r.complete).toBe(true)
    expect(r.provisional).toBe(false)
    expect(r.dummies).toEqual([{ groupId: 101, teamId: 99, points: 2, counted: true }])
  })

  it('Duo: max(N − 2(r − 1), 2) and the team Joker', () => {
    const s = fixture()
    const r = rankRound(s, s.rounds[1])
    expect(r.n).toBe(6)
    expect(r.entries.map((e) => [e.id, e.rank, e.basePoints, e.points])).toEqual([
      [11, 1, 6, 6],
      [10, 2, 4, 6],
      [12, 3, 2, 2],
    ])
  })

  it('a cancelled group lowers N and its entries and Dummies do not count', () => {
    const s = fixture()
    s.roundGroups = s.roundGroups.map((x) => (x.roundId === 1 && x.groupId === 101 ? { ...x, status: 'cancelled' } : x))
    const r = rankRound(s, s.rounds[0])
    expect(r.n).toBe(4)
    expect(byId(r.entries, 1)).toMatchObject({ rank: 1, points: 6 })
    expect(byId(r.entries, 6)).toMatchObject({ counted: false, rank: null, points: null })
    expect(r.dummies[0]).toMatchObject({ counted: false, points: 0 })
  })

  it('a cancelled round gives no points', () => {
    const s = fixture()
    const r = rankRound(s, { ...s.rounds[0], status: 'cancelled' })
    expect(r.cancelled).toBe(true)
    expect(r.entries.every((e) => e.points === null)).toBe(true)
  })

  it('unconfirmed groups are provisional and do not count', () => {
    const s = fixture()
    s.roundGroups = s.roundGroups.map((x) => (x.roundId === 1 && x.groupId === 101 ? { ...x, status: 'in_progress' } : x))
    const r = rankRound(s, s.rounds[0])
    expect(r.provisional).toBe(true)
    expect(r.complete).toBe(false)
    expect(byId(r.entries, 6).counted).toBe(false)
    expect(byId(r.entries, 1).rank).toBe(1)
  })

  it('time rounds: lowest wins and N/A uses the failure time', () => {
    const s = fixture()
    const timeRound = round(1, { measurement: 'time', winningMethod: 'lowest', typeSettings: { failure_time_ms: 600000 } })
    s.rounds = [timeRound]
    s.results = [
      { ...playerResult(1, 100, 1, 0), rawScore: null, rawTimeMs: 90000 },
      { ...playerResult(1, 100, 2, 0), rawScore: null, rawTimeMs: null, isFailure: true },
      { ...playerResult(1, 100, 3, 0), rawScore: null, rawTimeMs: 30000 },
    ]
    const r = rankRound(s, timeRound)
    expect(r.entries.map((e) => [e.id, e.rank, e.value])).toEqual([
      [3, 1, 30000],
      [1, 2, 90000],
      [2, 3, 600000],
    ])
  })

  it('shows Score (M) only when every counted score is at least a million', () => {
    const s = fixture()
    s.results = s.results.map((r) => (r.roundId === 1 ? { ...r, rawScore: (r.rawScore ?? 0) * 100_000 } : r))
    expect(rankRound(s, s.rounds[0]).millions).toBe(true)
    expect(rankRound(fixture(), fixture().rounds[0]).millions).toBe(false)
  })
})

describe('computeStandings', () => {
  it('Allround adds Single and Duo points per player; ties share a rank; the Dummies come last unranked', () => {
    const { standings } = computeAll(fixture())
    expect(standings.allround.map((r) => [r.key, r.total, r.rank])).toEqual([
      ['p1', 13.5, 1],
      ['p2', 10, 2],
      ['p3', 10, 2],
      ['p4', 8, 4],
      ['p6', 8, 4],
      ['p5', 3, 6],
      ['p7', 0, 7],
      ['dummy', 4, null],
    ])
    const p1 = standings.allround[0]
    expect(p1.jokersUsed).toBe(2)
    expect(p1.cells[1]).toMatchObject({ points: 7.5, joker: true, rank: 2 })
    expect(p1.cells[2]).toMatchObject({ points: 6, joker: true, rank: 2 })
  })

  it('Best single counts Single-play rounds only', () => {
    const { standings } = computeAll(fixture())
    expect(standings.bestSingle.map((r) => [r.key, r.total, r.rank])).toEqual([
      ['p1', 7.5, 1],
      ['p6', 6, 2],
      ['p2', 4, 3],
      ['p3', 4, 3],
      ['p4', 2, 5],
      ['p5', 1, 6],
      ['p7', 0, 7],
    ])
    expect(standings.bestSingle[0].jokersUsed).toBe(1)
  })

  it('Best team counts Duo rounds and has a Dummies row', () => {
    const { standings } = computeAll(fixture())
    expect(standings.bestTeam.map((r) => [r.key, r.total, r.rank])).toEqual([
      ['t10', 6, 1],
      ['t11', 6, 1],
      ['t12', 2, 3],
      ['dummy', 4, null],
    ])
    expect(standings.bestTeam[0].jokersUsed).toBe(1)
  })
})

describe('allroundRankHistory', () => {
  it('ranks every player after each complete round', () => {
    const s = fixture()
    const history = allroundRankHistory(s, computeAll(s).rankings)
    const at = (roundId: number, playerId: number) =>
      history.find((h) => h.roundId === roundId && h.playerId === playerId)
    expect(at(1, 1)).toMatchObject({ total: 7.5, rank: 1 })
    expect(at(1, 6)).toMatchObject({ total: 6, rank: 2 })
    expect(at(2, 6)).toMatchObject({ total: 8, rank: 4 })
    expect(at(2, 2)).toMatchObject({ total: 10, rank: 2 })
    // Only rounds 1 and 2 are complete.
    expect(new Set(history.map((h) => h.roundId))).toEqual(new Set([1, 2]))
  })
})

describe('computeSpotlight', () => {
  it('uses the last confirmed complete round, all tied top entries and the biggest climbers', () => {
    const s = fixture()
    const spotlight = computeSpotlight(s, computeAll(s))!
    expect(spotlight.round.id).toBe(2)
    expect(spotlight.top.map((e) => e.id).sort()).toEqual([10, 11])
    expect(spotlight.climbers.map((c) => c.playerId).sort()).toEqual([2, 3, 4])
    expect(spotlight.climbers.every((c) => c.gain === 1)).toBe(true)
  })

  it('is null without a complete round', () => {
    const s = fixture()
    s.roundGroups = s.roundGroups.map((x) => (x.status === 'confirmed' ? { ...x, status: 'in_progress' } : x))
    expect(computeSpotlight(s, computeAll(s))).toBeNull()
  })
})

describe('podiumPage', () => {
  it('Allround: ties share a place and the place after a tie is empty', () => {
    const s = fixture()
    const page = podiumPage(s, computeAll(s).standings, 'allround')
    expect(page.places.map((p) => p.entries.map((e) => e.key))).toEqual([['p1'], ['p2', 'p3'], []])
  })

  it('Best team lists the members and leaves out the Dummies', () => {
    const s = fixture()
    const page = podiumPage(s, computeAll(s).standings, 'best_team')
    expect(page.places[0].entries.map((e) => e.key)).toEqual(['t10', 't11'])
    expect(page.places[0].entries[0].members).toEqual(['P1', 'P2'])
    expect(page.places[1].entries).toEqual([])
    expect(page.places[2].entries.map((e) => e.key)).toEqual(['t12'])
  })

  it('Achievements: ranked by count, then rarity points', () => {
    const common = ACHIEVEMENT_DEFINITIONS.filter((a) => a.rarity === 'Common').map((a) => a.key)
    const rare = ACHIEVEMENT_DEFINITIONS.find((a) => a.rarity === 'Rare')!.key
    const a = (playerId: number, key: string): AchievementInfo => ({ playerId, key, roundId: null, earnedAt: '' })
    const s = fixture()
    s.achievements = [a(1, common[0]), a(1, common[1]), a(2, rare), a(3, common[0]), a(4, 'unknown_key')]
    const page = podiumPage(s, computeAll(s).standings, 'achievements')
    expect(page.places.map((p) => p.entries.map((e) => [e.key, e.value]))).toEqual([
      [['p1', 2]],
      [['p2', 1]],
      [['p3', 1]],
    ])
  })
})

describe('jokerBlockReason', () => {
  const s = fixture()
  it('allows an unplayed eligible round', () => {
    expect(jokerBlockReason(s, 1, s.rounds[2])).toBeNull()
  })
  it('blocks cancelled, not-allowed and started rounds', () => {
    expect(jokerBlockReason(s, 1, s.rounds[3])).toBe('cancelled')
    expect(jokerBlockReason(s, 1, s.rounds[4])).toBe('not_allowed')
    expect(jokerBlockReason(s, 1, s.rounds[0])).toBe('started')
  })
  it('a Duo round needs a complete team', () => {
    expect(jokerBlockReason(s, 7, s.rounds[2])).toBe('need_team')
  })
})

describe('nextRoundForGroup (16.1)', () => {
  it('suggests the first free unplayed round', () => {
    const result = nextRoundForGroup(fixture(), 100)
    expect(result.status).toBe('round')
    expect(result.status === 'round' && result.round.id).toBe(3)
  })

  it('treats reserved rounds as busy and waits when nothing is free', () => {
    // Round 5 is busy (group 101 is playing it); reserving round 3 leaves nothing.
    expect(nextRoundForGroup(fixture(), 100, new Set([3])).status).toBe('wait')
  })

  it('reports the round a group is playing, done and none', () => {
    const s = fixture()
    const playing = nextRoundForGroup(s, 101)
    expect(playing.status === 'playing' && playing.round.id).toBe(5)
    s.roundGroups = s.roundGroups.map((x) => (x.groupId === 100 ? { ...x, status: 'confirmed' } : x))
    expect(nextRoundForGroup(s, 100).status).toBe('done')
    expect(nextRoundForGroup(s, null).status).toBe('none')
  })
})

describe('tournamentProgress', () => {
  it('counts groups of active rounds only', () => {
    expect(tournamentProgress(fixture())).toEqual({ confirmed: 4, inProgress: 1, total: 8 })
  })
})
