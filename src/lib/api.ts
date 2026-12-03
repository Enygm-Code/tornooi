import type {
  CeremonyState,
  SessionStatus,
  StateSnapshot,
  ThemeKey,
  TvConfig,
} from '../shared/model'
import type { ExtraBallRule, Measurement, PlayType, TableSetup, WinningMethod } from '../shared/gameTypes'

export class ApiError extends Error {
  readonly status: number
  readonly details: Record<string, unknown>

  constructor(message: string, status: number, details: Record<string, unknown> = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
  }
}

export const SESSION_EXPIRED_EVENT = 'tornooi:session-expired'

function errorFrom(body: unknown, status: number): ApiError {
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
  const message =
    typeof record.error === 'string'
      ? record.error
      : status === 429
        ? 'Too many attempts. Please wait a few minutes and try again.'
        : 'Something went wrong. Please try again.'
  return new ApiError(message, status, record)
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    })
  } catch {
    throw new ApiError('No connection to the tournament server. Check your internet connection and try again.', 0)
  }
  if (response.status === 401) window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT))
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    if (response.ok) throw new ApiError('The tournament service returned an invalid response.', 502)
  }
  if (!response.ok) throw errorFrom(body, response.status)
  if (typeof body !== 'object' || body === null) {
    throw new ApiError('The tournament service returned an invalid response.', 502)
  }
  return body as T
}

function send<T>(method: string, path: string, body: unknown = {}): Promise<T> {
  return request<T>(path, { method, body: JSON.stringify(body) })
}

let cachedState: StateSnapshot | null = null
let stateEtag: string | null = null

/** GET /api/state with ETag support (304 → cached copy). */
async function fetchState(): Promise<StateSnapshot> {
  let response: Response
  try {
    response = await fetch('/api/state', {
      credentials: 'same-origin',
      headers: stateEtag && cachedState ? { 'If-None-Match': stateEtag } : {},
    })
  } catch {
    throw new ApiError('No connection to the tournament server.', 0)
  }
  if (response.status === 401) window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT))
  if (response.status === 304 && cachedState) return cachedState
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    throw new ApiError('The tournament service returned an invalid response.', 502)
  }
  if (!response.ok) throw errorFrom(body, response.status)
  cachedState = body as StateSnapshot
  stateEtag = response.headers.get('ETag')
  return cachedState
}

export type ResultInput = {
  playerId: number | null
  teamId: number | null
  rawScore: number | null
  rawTimeMs: number | null
  isFailure: boolean
  notes: string | null
}

export type GameTypeInput = {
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
}

export type RoundInput = {
  gameTypeId: number
  tableId: number
  extraBallRule: ExtraBallRule
  targetScore: number | null
  jokerEligible: boolean
  /** Only real overrides plus values required on the round. */
  roundSettings: Record<string, unknown>
  notes: string
}

export type TeamInput = {
  /** Blank = "Team N". */
  name: string
  colorHex: string
  iconKey: string
  player1Id: number | null
  player2Id: number | null
}

export type SettingsInput = {
  playerThemeDefault?: ThemeKey
  tvTheme?: ThemeKey
  tv?: TvConfig
}

export type PushSubscriptionInput = {
  playerId: number
  lang: 'en' | 'nl'
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } }
}

type Ok = { ok: true }

export const api = {
  // ---- session
  session: () => request<SessionStatus>('/api/me'),
  state: fetchState,
  eventLogin: (password: string) => send<SessionStatus>('POST', '/api/auth/event', { password }),
  adminLogin: (password: string) => send<SessionStatus>('POST', '/api/auth/admin', { password }),
  logout: () => send<SessionStatus>('POST', '/api/auth/logout'),
  logoutAdmin: () => send<SessionStatus>('POST', '/api/auth/admin/logout'),
  changePassword: (kind: 'event' | 'admin', currentPassword: string, newPassword: string, repeatPassword: string) =>
    send<Ok>('POST', '/api/auth/password', { kind, currentPassword, newPassword, repeatPassword }),

  // ---- tournament (admin)
  createTournament: (name: string, iconKey: string) => send<Ok>('POST', '/api/tournament', { name, iconKey }),
  updateTournament: (input: { name?: string; iconKey?: string }) => send<Ok>('PATCH', '/api/tournament', input),
  publish: () => send<Ok>('POST', '/api/tournament/publish', { confirm: true }),
  deleteToken: () =>
    send<{ deleteToken: string; expiresInSeconds: number }>('POST', '/api/tournament/delete-token', { confirm: true }),
  deleteTournament: (name: string, deleteToken: string) =>
    send<Ok>('DELETE', '/api/tournament', { confirm: true, name, deleteToken }),
  setJokerSettings: (input: { jokerAllocationOpen?: boolean; maxJokersPerPlayer?: number }) =>
    send<Ok>('PATCH', '/api/tournament/jokers', input),
  setCommentsEnabled: (enabled: boolean) => send<Ok>('PATCH', '/api/tournament/comments', { enabled }),
  updateSettings: (input: SettingsInput) => send<Ok>('PATCH', '/api/settings', input),
  /** null ends the podium. */
  setCeremony: (ceremony: CeremonyState | null) => send<Ok>('PUT', '/api/ceremony', { ceremony }),

  // ---- players / teams / groups (admin)
  createPlayer: (name: string) => send<Ok>('POST', '/api/players', { name }),
  updatePlayer: (id: number, name: string) => send<Ok>('PATCH', `/api/players/${id}`, { name }),
  deletePlayer: (id: number) => send<Ok>('DELETE', `/api/players/${id}`, { confirm: true }),
  createTeam: (input: TeamInput) => send<Ok>('POST', '/api/teams', input),
  updateTeam: (id: number, input: TeamInput) => send<Ok>('PATCH', `/api/teams/${id}`, input),
  deleteTeam: (id: number) => send<Ok>('DELETE', `/api/teams/${id}`, { confirm: true }),
  /** Creates "Group A", "Group B", ... without teams. */
  createGroup: () => send<Ok>('POST', '/api/groups', {}),
  /** teamIds: 0–2 team ids. */
  updateGroup: (id: number, input: { name?: string; teamIds?: number[] }) =>
    send<Ok>('PATCH', `/api/groups/${id}`, input),
  deleteGroup: (id: number) => send<Ok>('DELETE', `/api/groups/${id}`, { confirm: true }),

  // ---- libraries (admin)
  createTable: (name: string) => send<Ok>('POST', '/api/tables', { name }),
  updateTable: (id: number, input: { name?: string; isActive?: boolean }) =>
    send<Ok>('PATCH', `/api/tables/${id}`, input),
  deleteTable: (id: number) => send<Ok>('DELETE', `/api/tables/${id}`, { confirm: true }),
  createGameType: (input: GameTypeInput) => send<Ok>('POST', '/api/game-types', input),
  updateGameType: (id: number, input: Partial<GameTypeInput>) => send<Ok>('PATCH', `/api/game-types/${id}`, input),
  deleteGameType: (id: number) => send<Ok>('DELETE', `/api/game-types/${id}`, { confirm: true }),

  // ---- rounds (admin)
  createRound: (input: RoundInput) => send<Ok>('POST', '/api/rounds', input),
  updateRound: (id: number, input: RoundInput) => send<Ok>('PATCH', `/api/rounds/${id}`, input),
  cancelRound: (id: number) => send<Ok>('POST', `/api/rounds/${id}/cancel`, { confirm: true }),
  restoreRound: (id: number) => send<Ok>('POST', `/api/rounds/${id}/restore`, { confirm: true }),
  deleteRound: (id: number, confirmationText: string) =>
    send<Ok>('DELETE', `/api/rounds/${id}`, { confirm: true, confirmationText }),

  // ---- scores
  /** Draft save (status → in_progress). Any player after publishing. */
  saveScores: (roundId: number, groupId: number, results: ResultInput[]) =>
    send<Ok>('PUT', `/api/rounds/${roundId}/groups/${groupId}/scores`, { results }),
  /** Saves the given results and confirms the group in one batch. */
  confirmScores: (roundId: number, groupId: number, results: ResultInput[]) =>
    send<Ok>('POST', `/api/rounds/${roundId}/groups/${groupId}/confirm`, { confirm: true, results }),
  correctScores: (roundId: number, groupId: number, results: ResultInput[]) =>
    send<Ok>('POST', `/api/rounds/${roundId}/groups/${groupId}/corrections`, { confirm: true, results }),
  reopenGroup: (roundId: number, groupId: number) =>
    send<Ok>('POST', `/api/rounds/${roundId}/groups/${groupId}/reopen`, { confirm: true }),
  cancelGroup: (roundId: number, groupId: number) =>
    send<Ok>('POST', `/api/rounds/${roundId}/groups/${groupId}/cancel`, { confirm: true }),
  restoreGroup: (roundId: number, groupId: number) =>
    send<Ok>('POST', `/api/rounds/${roundId}/groups/${groupId}/restore`, { confirm: true }),

  // ---- players (honour system, event password)
  /** Replaces the player's whole Joker allocation (admin may do this any time). */
  setPlayerJokers: (playerId: number, roundIds: number[]) =>
    send<Ok>('PUT', `/api/players/${playerId}/jokers`, { roundIds }),
  /** null = use the team icon. */
  setPlayerIcon: (playerId: number, iconKey: string | null) =>
    send<Ok>('PUT', `/api/players/${playerId}/icon`, { iconKey }),
  recordPlayerAction: (playerId: number, action: 'claimed' | 'theme' | 'viewed') =>
    send<Ok>('POST', `/api/players/${playerId}/actions`, { action }),

  // ---- comments
  postComment: (body: string, playerId: number | null) =>
    send<Ok>('POST', '/api/comments', playerId === null ? { body } : { body, playerId }),
  deleteComment: (id: number) => send<Ok>('DELETE', `/api/comments/${id}`, { confirm: true }),

  // ---- push
  pushPublicKey: () => request<{ publicKey: string }>('/api/push/key'),
  pushSubscribe: (input: PushSubscriptionInput) => send<Ok>('POST', '/api/push/subscribe', input),
  pushUnsubscribe: (endpoint: string) => send<Ok>('POST', '/api/push/unsubscribe', { endpoint }),
}
