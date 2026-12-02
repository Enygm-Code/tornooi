import type { AdminGameType, Group, JokerAllocation, PlayerAchievementsResponse, Round, ScoreEntryInput, ScoreResult, ScoreStatus, SessionStatus, Team, TournamentState } from './types'

export class ApiError extends Error {
  readonly status: number

  constructor(
    message: string,
    status: number,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

let cachedState: TournamentState | null = null
let stateEtag: string | null = null

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })

  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent('tornooi:session-expired'))
  }

  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    if (response.ok) throw new ApiError('The tournament service returned an invalid response.', 502)
  }

  if (!response.ok) {
    const message =
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string'
        ? body.error
        : 'Something went wrong. Please try again.'
    throw new ApiError(message, response.status)
  }

  if (typeof body !== 'object' || body === null) {
    throw new ApiError('The tournament service returned an invalid response.', 502)
  }

  return body as T
}

async function requestState(): Promise<TournamentState> {
  const response = await fetch('/api/state', {
    credentials: 'same-origin',
    headers: stateEtag ? { 'If-None-Match': stateEtag } : {},
  })

  if (response.status === 401) {
    window.dispatchEvent(new CustomEvent('tornooi:session-expired'))
  }
  if (response.status === 304 && cachedState) return cachedState

  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    if (response.ok) throw new ApiError('The tournament service returned an invalid response.', 502)
  }
  if (!response.ok) {
    const message =
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string'
        ? body.error
        : 'Something went wrong. Please try again.'
    throw new ApiError(message, response.status)
  }
  if (typeof body !== 'object' || body === null) {
    throw new ApiError('The tournament service returned an invalid response.', 502)
  }

  cachedState = body as TournamentState
  stateEtag = response.headers.get('ETag')
  return cachedState
}

export const api = {
  session: () => request<SessionStatus>('/api/me'),
  state: requestState,
  eventLogin: (password: string) =>
    request<SessionStatus>('/api/auth/event', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  adminLogin: (password: string) =>
    request<SessionStatus>('/api/auth/admin', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () =>
    request<SessionStatus>('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  logoutAdmin: () =>
    request<SessionStatus>('/api/auth/admin/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  createTournament: (name: string, iconKey: string) =>
    request<TournamentState>('/api/tournament', {
      method: 'POST',
      body: JSON.stringify({ name, iconKey }),
    }),
  createPlayer: (name: string) =>
    request<{ player: { id: number; name: string; iconKey: string | null } }>('/api/players', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  updatePlayer: (id: number, name: string) =>
    request<{ player: { id: number; name: string; iconKey: string | null } }>(`/api/players/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),
  deletePlayer: (id: number) =>
    request<{ deleted: boolean; impact: { teamName: string | null; teamBecomesIncomplete: boolean; resultsDeleted: number; jokersDeleted: number } }>(
      `/api/players/${id}`,
      {
        method: 'DELETE',
        body: JSON.stringify({ confirm: true }),
      },
    ),
  createTeam: (input: { name: string; player1Id: number; player2Id: number }) =>
    request<{ team: Team }>('/api/teams', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateTeam: (id: number, input: { name: string }) =>
    request<{ team: Team }>(`/api/teams/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteTeam: (id: number) =>
    request<{ deleted: boolean; impact: { groupAssignmentsDeleted: number; duoResultsDeleted: number; jokersDeleted: number } }>(
      `/api/teams/${id}`,
      { method: 'DELETE', body: JSON.stringify({ confirm: true }) },
    ),
  createGroup: (name: string, teamIds: [number, number]) =>
    request<{ group: Group }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name, teamIds }),
    }),
  updateGroup: (id: number, input: { name: string }) =>
    request<{ group: Group }>(`/api/groups/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteGroup: (id: number) =>
    request<{ deleted: boolean; impact: { resultsDeleted: number; roundStatusesDeleted: number } }>(
      `/api/groups/${id}`,
      { method: 'DELETE', body: JSON.stringify({ confirm: true }) },
    ),
  getTables: () =>
    request<{ tables: { id: number; name: string; isActive: boolean; usedByRounds: number }[] }>('/api/tables'),
  createTable: (name: string) =>
    request<{ table: { id: number; name: string; isActive: boolean } }>('/api/tables', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  updateTable: (id: number, input: { name?: string; isActive?: boolean }) =>
    request<{ table: { id: number; name: string; isActive: boolean } }>(`/api/tables/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteTable: (id: number) =>
    request<{ deleted: boolean }>(`/api/tables/${id}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirm: true }),
    }),
  getGameTypes: () =>
    request<{ gameTypes: AdminGameType[] }>('/api/game-types'),
  createGameType: (input: {
    name: string
    shortDescription: string
    shortDescriptionNl: string
    ruleKind: string
    playType: 'single' | 'duo'
    tableGameSetup: 'one_player' | 'two_player' | 'four_player'
    measurement: 'score' | 'time'
    winningMethod: 'highest' | 'lowest' | 'closest'
    extraBallDefault: 'play' | 'dont_play' | 'just_plunge'
  }) =>
    request<{ gameType: AdminGameType }>('/api/game-types', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateGameType: (id: number, input: { name?: string; isActive?: boolean }) =>
    request<{ gameType: AdminGameType }>(`/api/game-types/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteGameType: (id: number) =>
    request<{ deleted: boolean }>(`/api/game-types/${id}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirm: true }),
    }),
  createRound: (input: { gameTypeId: number; tableId: number; targetScore?: number; notes?: string; jokerEligible?: boolean }) =>
    request<{ round: Round }>('/api/rounds', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  cancelRound: (id: number) =>
    request<{ round: Round }>(`/api/rounds/${id}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ confirm: true }),
    }),
  restoreRound: (id: number) =>
    request<{ round: Round }>(`/api/rounds/${id}/restore`, {
      method: 'POST',
      body: JSON.stringify({ confirm: true }),
    }),
  deleteRound: (id: number, confirmationText: string) =>
    request<{ deleted: boolean; roundNumber: number }>(`/api/rounds/${id}`, {
      method: 'DELETE',
      body: JSON.stringify({ confirm: true, confirmationText }),
    }),
  getScores: (roundId: number, groupId: number) =>
    request<{ roundId: number; groupId: number; status: ScoreStatus; results: ScoreResult[] }>(
      `/api/rounds/${roundId}/groups/${groupId}/scores`,
    ),
  saveScores: (roundId: number, groupId: number, results: ScoreEntryInput[]) =>
    request<{ roundId: number; groupId: number; status: ScoreStatus; results: ScoreResult[] }>(
      `/api/rounds/${roundId}/groups/${groupId}/scores`,
      { method: 'PUT', body: JSON.stringify({ results }) },
    ),
  confirmScores: (roundId: number, groupId: number) =>
    request<{ roundId: number; groupId: number; status: ScoreStatus; confirmedAt: string; results: ScoreResult[] }>(
      `/api/rounds/${roundId}/groups/${groupId}/confirm`,
      { method: 'POST', body: JSON.stringify({ confirm: true }) },
    ),
  correctScores: (roundId: number, groupId: number, description: string, results: ScoreEntryInput[]) =>
    request<{ roundId: number; groupId: number; status: ScoreStatus; results: ScoreResult[] }>(
      `/api/rounds/${roundId}/groups/${groupId}/corrections`,
      { method: 'POST', body: JSON.stringify({ description, results }) },
    ),
  getJokers: () =>
    request<{ jokerAllocationOpen: boolean; maxJokersPerPlayer: number; allocations: JokerAllocation[] }>('/api/jokers'),
  allocateJoker: (roundId: number, playerId: number) =>
    request<{ allocation: { roundId: number; playerIds: number[]; teamId: number | null; assignedAt: string }; allocations: JokerAllocation[] }>(
      '/api/jokers',
      { method: 'POST', body: JSON.stringify({ roundId, playerId }) },
    ),
  clearJoker: (roundId: number, playerId: number) =>
    request<{ cleared: boolean; roundId: number; playerId: number; allocations: JokerAllocation[] }>(
      `/api/jokers/${roundId}/${playerId}`,
      { method: 'DELETE' },
    ),
  getComments: () =>
    request<{ commentsEnabled: boolean; comments: { id: number; body: string; createdAt: string }[] }>('/api/comments'),
  postComment: (body: string, playerId: number | null) =>
    request<{ comment: { id: number | null; body: string; createdAt: string } }>('/api/comments', {
      method: 'POST',
      body: JSON.stringify({ body, ...(playerId === null ? {} : { playerId }) }),
    }),
  setCommentsEnabled: (enabled: boolean) =>
    request<{ commentsEnabled: boolean }>('/api/tournament/comments', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  updateJokerSettings: (settings: { jokerAllocationOpen?: boolean; maxJokersPerPlayer?: number }) =>
    request<{ jokerAllocationOpen: boolean; maxJokersPerPlayer: number }>('/api/tournament/jokers', {
      method: 'PATCH',
      body: JSON.stringify(settings),
    }),
  recordPlayerAction: (playerId: number, action: 'claimed' | 'theme') =>
    request<{ playerId: number; action: 'claimed' | 'theme'; recorded: boolean }>(
      `/api/players/${playerId}/actions`,
      { method: 'POST', body: JSON.stringify({ action }) },
    ),
  playerAchievements: (playerId: number) =>
    request<PlayerAchievementsResponse>(`/api/players/${playerId}/achievements`),
}
