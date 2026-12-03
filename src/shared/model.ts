// The read model returned by GET /api/state. Field names are camelCase versions of
// the D1 columns; derived values (standings) are computed with ./compute.
import type { ExtraBallRule, Measurement, PlayType, TableSetup, WinningMethod } from './gameTypes'
import type { Standings } from './compute'

export const THEME_KEYS = [
  'the_zone',
  'white',
  'black',
  'retro_arcade',
  'spring',
  'summer',
  'autumn',
  'winter',
  'valentine',
  'easter',
  'halloween',
  'christmas',
] as const
export type ThemeKey = (typeof THEME_KEYS)[number]
export const THEME_LABELS: Readonly<Record<ThemeKey, string>> = {
  the_zone: 'The Zone',
  white: 'White',
  black: 'Black',
  retro_arcade: 'Retro Arcade',
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
  valentine: 'Valentine',
  easter: 'Easter',
  halloween: 'Halloween',
  christmas: 'Christmas',
}
export function isThemeKey(value: unknown): value is ThemeKey {
  return typeof value === 'string' && (THEME_KEYS as readonly string[]).includes(value)
}

export type TvView = 'allround' | 'best_single' | 'best_team'
export const TV_VIEWS: readonly TvView[] = ['allround', 'best_single', 'best_team']
export type TvSlide = TvView | 'spotlight'
export type ScrollMode = 'latest_confirmed' | 'round' | 'far_right'

export interface TvConfig {
  views: TvView[]
  rotate: boolean
  intervalSeconds: number
  maxEntries: number
  scrollMode: ScrollMode
  scrollRoundId: number | null
  spotlight: boolean
  individualIntervals: boolean
  slideIntervals: Record<TvSlide, number>
}

export type CeremonyView = 'allround' | 'best_team' | 'best_single' | 'achievements'
/** Podium pages in their fixed order. */
export const CEREMONY_VIEWS: readonly CeremonyView[] = ['allround', 'best_team', 'best_single', 'achievements']
export interface CeremonyState {
  view: CeremonyView
  revealed: 0 | 1 | 2 | 3
}

export const DEFAULT_TV_CONFIG: TvConfig = {
  views: ['allround', 'best_single', 'best_team'],
  rotate: true,
  intervalSeconds: 15,
  maxEntries: 30,
  scrollMode: 'latest_confirmed',
  scrollRoundId: null,
  spotlight: true,
  individualIntervals: false,
  slideIntervals: { allround: 15, best_single: 15, best_team: 15, spotlight: 15 },
}

function intIn(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : null
}

/** Reads stored TV settings tolerantly: invalid or missing values fall back to the defaults. */
export function parseTvConfig(value: unknown): TvConfig {
  const raw = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
  const views = Array.isArray(raw.views)
    ? TV_VIEWS.filter((view) => (raw.views as unknown[]).includes(view))
    : []
  const intervalSeconds = intIn(raw.intervalSeconds, 5, 30) ?? DEFAULT_TV_CONFIG.intervalSeconds
  const slideRaw = typeof raw.slideIntervals === 'object' && raw.slideIntervals !== null
    ? (raw.slideIntervals as Record<string, unknown>)
    : {}
  const slideIntervals = {} as Record<TvSlide, number>
  for (const slide of [...TV_VIEWS, 'spotlight'] as TvSlide[]) {
    slideIntervals[slide] = intIn(slideRaw[slide], 5, 30) ?? intervalSeconds
  }
  const scrollMode: ScrollMode =
    raw.scrollMode === 'round' || raw.scrollMode === 'far_right' || raw.scrollMode === 'latest_confirmed'
      ? raw.scrollMode
      : DEFAULT_TV_CONFIG.scrollMode
  return {
    views: views.length > 0 ? views : [...DEFAULT_TV_CONFIG.views],
    rotate: typeof raw.rotate === 'boolean' ? raw.rotate : DEFAULT_TV_CONFIG.rotate,
    intervalSeconds,
    maxEntries: intIn(raw.maxEntries, 5, 60) ?? DEFAULT_TV_CONFIG.maxEntries,
    scrollMode,
    scrollRoundId: intIn(raw.scrollRoundId, 1, Number.MAX_SAFE_INTEGER),
    spotlight: typeof raw.spotlight === 'boolean' ? raw.spotlight : true,
    individualIntervals: typeof raw.individualIntervals === 'boolean' ? raw.individualIntervals : false,
    slideIntervals,
  }
}

export function parseCeremony(value: unknown): CeremonyState | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  if (!CEREMONY_VIEWS.includes(raw.view as CeremonyView)) return null
  const revealed = intIn(raw.revealed, 0, 3) ?? 0
  return { view: raw.view as CeremonyView, revealed: revealed as CeremonyState['revealed'] }
}

/** The effective rotation interval of a slide, in seconds. */
export function slideSeconds(config: TvConfig, slide: TvSlide): number {
  return config.individualIntervals ? config.slideIntervals[slide] : config.intervalSeconds
}

export type TournamentStatus = 'draft' | 'published'
export type GroupStatus = 'not_started' | 'in_progress' | 'confirmed' | 'cancelled'

export interface TournamentInfo {
  id: number
  name: string
  iconKey: string
  status: TournamentStatus
  jokerAllocationOpen: boolean
  maxJokersPerPlayer: number
  nextRoundNumber: number
  commentsEnabled: boolean
  createdAt: string
  publishedAt: string | null
}

export interface SettingsInfo {
  playerThemeDefault: ThemeKey
  tvTheme: ThemeKey
  tv: TvConfig
  ceremony: CeremonyState | null
}

export interface PlayerInfo {
  id: number
  name: string
  iconKey: string | null
}

export interface TeamInfo {
  id: number
  name: string
  colorHex: string
  iconKey: string
  isDummy: boolean
  /** Player ids in member_slot order (0, 1 or 2 entries). */
  memberIds: number[]
}

export interface GroupInfo {
  id: number
  name: string
  sortOrder: number
  teamIds: number[]
}

export interface RoundInfo {
  id: number
  roundNumber: number
  gameTypeId: number | null
  gameTypeName: string
  descriptionEn: string
  descriptionNl: string
  ruleKind: string
  tableId: number | null
  tableName: string
  playType: PlayType
  tableGameSetup: TableSetup
  measurement: Measurement
  winningMethod: WinningMethod
  extraBallRule: ExtraBallRule
  targetScore: number | null
  /** Game Type defaults at creation. */
  typeSettings: Record<string, unknown>
  /** Per-round overrides only. */
  roundSettings: Record<string, unknown>
  notes: string
  jokerEligible: boolean
  status: 'active' | 'cancelled'
  createdAt: string
}

export interface RoundGroupInfo {
  roundId: number
  groupId: number
  status: GroupStatus
  playingOrder: number[]
  orderSeed: number
  confirmedAt: string | null
}

export interface ResultInfo {
  roundId: number
  groupId: number
  kind: 'player' | 'team'
  playerId: number | null
  teamId: number | null
  rawScore: number | null
  rawTimeMs: number | null
  isFailure: boolean
  notes: string | null
}

export interface JokerInfo {
  roundId: number
  playerId: number
  teamId: number | null
  assignedAt: string
}

export interface CommentInfo {
  id: number
  body: string
  createdAt: string
}

export interface AchievementInfo {
  playerId: number
  key: string
  roundId: number | null
  earnedAt: string
}

export interface TableLibraryInfo {
  id: number
  name: string
  isActive: boolean
  usedByRounds: number
}

export interface GameTypeLibraryInfo {
  id: number
  name: string
  shortDescription: string
  shortDescriptionNl: string
  ruleKind: string
  isActive: boolean
  playType: PlayType
  tableGameSetup: TableSetup
  measurement: Measurement
  winningMethod: WinningMethod
  extraBallDefault: ExtraBallRule
  settings: Record<string, unknown>
  usedByRounds: number
}

export type PasswordSource = 'hash' | 'secret' | 'none'
export interface AdminInfo {
  eventPassword: PasswordSource
  adminPassword: PasswordSource
}

export interface StateSnapshot {
  tournament: TournamentInfo | null
  settings: SettingsInfo
  players: PlayerInfo[]
  teams: TeamInfo[]
  groups: GroupInfo[]
  rounds: RoundInfo[]
  roundGroups: RoundGroupInfo[]
  results: ResultInfo[]
  jokers: JokerInfo[]
  /**
   * True when a tournament exists (also a Draft hidden from players) and comments are
   * enabled. Use this (not tournament.commentsEnabled) on player pages.
   */
  commentsEnabled: boolean
  /** Newest first, at most 300. Empty when comments are off (except for the admin). */
  comments: CommentInfo[]
  achievements: AchievementInfo[]
  tables: TableLibraryInfo[]
  gameTypes: GameTypeLibraryInfo[]
  /** Computed on the server with computeAll(). */
  standings: Standings
  /** Only for admin sessions. */
  admin: AdminInfo | null
  serverTime: string
}

export interface SessionStatus {
  eventAuthenticated: boolean
  adminAuthenticated: boolean
}
