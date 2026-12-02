import type { AchievementKey, AchievementRarity } from '../shared/achievements'

export type Tournament = {
  id: number
  name: string
  iconKey: string
  status: 'draft' | 'published'
  jokerAllocationOpen: boolean
  maxJokersPerPlayer: number
  nextRoundNumber: number
  commentsEnabled: boolean
}

export type Player = {
  id: number
  name: string
  iconKey: string | null
}

export type Team = {
  id: number
  name: string
  colorHex: string
  iconKey: string
  isDummy: boolean
  members: Player[]
}

export type Group = {
  id: number
  name: string
  sortOrder: number
  teams: Team[]
}

export type AdminGameType = {
  id: number
  name: string
  shortDescription: string
  shortDescriptionNl: string
  ruleKind: string
  isActive: boolean
  playType: 'single' | 'duo'
  tableGameSetup: 'one_player' | 'two_player' | 'four_player'
  measurement: 'score' | 'time'
  winningMethod: 'highest' | 'lowest' | 'closest'
  extraBallDefault: 'play' | 'dont_play' | 'just_plunge'
  settings: Record<string, unknown>
  usedByRounds?: number
}

export type Round = {
  id: number
  roundNumber: number
  gameTypeName: string
  ruleKind: string
  tableName: string
  playType: 'single' | 'duo'
  tableGameSetup: 'one_player' | 'two_player' | 'four_player'
  measurement: 'score' | 'time'
  winningMethod: 'highest' | 'lowest' | 'closest'
  targetScore: number | null
  jokerEligible: boolean
  status: 'active' | 'cancelled'
  notes: string
  groups: RoundGroup[]
}

export type RoundGroup = {
  groupId: number
  groupName: string
  status: ScoreStatus
  enteredCount: number
  participantCount: number
}

export type ScoreStatus = 'not_started' | 'in_progress' | 'confirmed' | 'cancelled'

export type ScoreResult = {
  resultKind: 'player' | 'team'
  playerId: number | null
  teamId: number | null
  rawScore: number | null
  rawTimeMs: number | null
  isFailure: boolean
  notes: string | null
  enteredAt: string
  updatedAt: string | null
}

export type ScoreEntryInput = {
  playerId: number | null
  teamId: number | null
  rawScore: number | null
  rawTimeMs: number | null
  isFailure: boolean
  notes: string | null
}

export type JokerAllocation = {
  roundId: number
  playerId: number
  teamId: number | null
  assignedAt: string
}

export type PlayerAchievement = {
  key: AchievementKey
  earnedAt: string
  roundNumber: number | null
}

export type PlayerAchievementsResponse = {
  playerId: number
  catalogue: readonly {
    key: AchievementKey
    name: string
    rarity: AchievementRarity
    rule: string
  }[]
  unlocked: readonly PlayerAchievement[]
}

export type Standing = {
  id: number
  name: string
  iconKey: string | null
  rank: number | null
  points: number
  isDummy?: boolean
}

export type TournamentState = {
  tournament: Tournament | null
  players: Player[]
  teams: Team[]
  groups: Group[]
  rounds: Round[]
  tables: { id: number; name: string; isActive: boolean }[]
  gameTypes: { id: number; name: string; ruleKind: string; isActive: boolean }[]
  comments: { id: number; body: string; createdAt: string }[]
  standings?: {
    allround: Standing[]
    bestSingle: Standing[]
    bestTeam: Standing[]
  }
}

export type SessionStatus = {
  eventAuthenticated: boolean
  adminAuthenticated: boolean
}
