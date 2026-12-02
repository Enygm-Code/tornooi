export interface ScoreEntryInput {
  playerId: number | null
  teamId: number | null
  rawScore: number | null
  rawTimeMs: number | null
  isFailure: boolean
  notes: string | null
}

export type ScoreValidation =
  | { entries: ScoreEntryInput[] }
  | { error: string }

export function getFailureTimeMs(
  typeSettings: string,
  roundSettings: string,
): number | null {
  const type = parseObject(typeSettings)
  const overrides = parseObject(roundSettings)
  const value = overrides?.failure_time_ms ?? type?.failure_time_ms
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : null
}

export function resolveStoredFailureTime(
  isFailure: boolean,
  rawTimeMs: number | null,
  failureTimeMs: number | null,
): number | null {
  return rawTimeMs ?? (isFailure ? failureTimeMs : null)
}

export function resolveFailureTimes(
  entries: readonly ScoreEntryInput[],
  failureTimeMs: number | null,
): ScoreValidation {
  const resolved: ScoreEntryInput[] = []
  for (const entry of entries) {
    if (!entry.isFailure) {
      resolved.push(entry)
      continue
    }
    if (failureTimeMs === null) {
      return { error: 'This round has no configured failure_time_ms for an N/A result.' }
    }
    if (entry.rawTimeMs !== null && entry.rawTimeMs !== failureTimeMs) {
      return { error: 'An N/A result must use this round’s configured failure_time_ms.' }
    }
    resolved.push({ ...entry, rawTimeMs: failureTimeMs })
  }
  return { entries: resolved }
}

export function validateScoreEntries(
  value: unknown,
  playType: 'single' | 'duo',
  measurement: 'score' | 'time',
  participantIds: ReadonlySet<number>,
  requireComplete: boolean,
): ScoreValidation {
  if (!Array.isArray(value)) {
    return { error: 'results must be an array.' }
  }

  const seen = new Set<number>()
  const entries: ScoreEntryInput[] = []
  for (const candidate of value) {
    if (!isRecord(candidate)) return { error: 'Each result must be an object.' }
    const allowed = ['playerId', 'teamId', 'rawScore', 'rawTimeMs', 'isFailure', 'notes']
    if (Object.keys(candidate).some((key) => !allowed.includes(key))) {
      return { error: 'Result fields are invalid.' }
    }

    const participantId = playType === 'single' ? candidate.playerId : candidate.teamId
    const otherId = playType === 'single' ? candidate.teamId : candidate.playerId
    if (
      !isPositiveInteger(participantId) ||
      otherId !== undefined && otherId !== null ||
      !participantIds.has(participantId)
    ) {
      return {
        error: playType === 'single'
          ? 'Each result must reference a player in this group.'
          : 'Each result must reference a complete team in this group.',
      }
    }
    if (seen.has(participantId)) return { error: 'Each participant may have only one result.' }
    seen.add(participantId)

    const rawScore = candidate.rawScore === undefined ? null : candidate.rawScore
    const rawTimeMs = candidate.rawTimeMs === undefined ? null : candidate.rawTimeMs
    if (!isNullableNonNegativeInteger(rawScore) || !isNullableNonNegativeInteger(rawTimeMs)) {
      return { error: 'Scores and times must be non-negative whole numbers or null.' }
    }
    const isFailure = candidate.isFailure === undefined ? false : candidate.isFailure
    if (typeof isFailure !== 'boolean') return { error: 'isFailure must be a boolean.' }
    if (candidate.notes !== undefined && candidate.notes !== null &&
      (typeof candidate.notes !== 'string' || candidate.notes.length > 500)) {
      return { error: 'notes must be text of at most 500 characters or null.' }
    }
    const notes = typeof candidate.notes === 'string' ? candidate.notes : null

    if (measurement === 'score') {
      if (rawTimeMs !== null || isFailure) {
        return { error: 'Score rounds accept rawScore only.' }
      }
    } else if (rawScore !== null) {
      return { error: 'Time rounds accept rawTimeMs only.' }
    }

    const hasValue = measurement === 'score' ? rawScore !== null : rawTimeMs !== null || isFailure
    if (isFailure && measurement !== 'time') {
      return { error: 'isFailure is only valid for a time result.' }
    }
    if (requireComplete && !hasValue) {
      return { error: 'Every participant must have a score, time, or time failure.' }
    }

    entries.push({
      playerId: playType === 'single' ? participantId : null,
      teamId: playType === 'duo' ? participantId : null,
      rawScore,
      rawTimeMs,
      isFailure,
      notes,
    })
  }

  if (requireComplete && (entries.length !== participantIds.size || seen.size !== participantIds.size)) {
    return { error: 'A result is required for every participant in this group.' }
  }
  return { entries }
}

function parseObject(value: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(value)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null
  } catch {
    return null
  }
}

export function jokerParticipantIds(
  playType: 'single' | 'duo',
  selectedPlayerId: number,
  teamMemberIds: readonly number[],
): number[] | null {
  if (!teamMemberIds.includes(selectedPlayerId)) return null
  if (playType === 'single') return [selectedPlayerId]
  if (teamMemberIds.length !== 2) return null
  return [...teamMemberIds].sort((a, b) => a - b)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isNullableNonNegativeInteger(value: unknown): value is number | null {
  return value === null ||
    (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
}
