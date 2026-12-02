import { describe, expect, it } from 'vitest'
import { rankResultsBySortKey } from '../shared/domainRules'
import {
  getFailureTimeMs,
  jokerParticipantIds,
  resolveFailureTimes,
  resolveStoredFailureTime,
  validateScoreEntries,
} from './gameplayRules'

describe('score draft validation', () => {
  it('accepts partial drafts but requires every participant for confirmation', () => {
    const participants = new Set([11, 12])
    expect(
      validateScoreEntries(
        [{ playerId: 11, rawScore: 0 }],
        'single',
        'score',
        participants,
        false,
      ),
    ).toMatchObject({ entries: [{ playerId: 11, rawScore: 0 }] })
    expect(
      validateScoreEntries(
        [{ playerId: 11, rawScore: 0 }],
        'single',
        'score',
        participants,
        true,
      ),
    ).toMatchObject({ error: expect.any(String) })
  })

  it('rejects duplicate or out-of-group participants and invalid score kinds', () => {
    const participants = new Set([11])
    expect(
      validateScoreEntries(
        [{ playerId: 11 }, { playerId: 11 }],
        'single',
        'score',
        participants,
        false,
      ),
    ).toMatchObject({ error: expect.stringContaining('only one') })
    expect(
      validateScoreEntries(
        [{ playerId: 99, rawScore: 5 }],
        'single',
        'score',
        participants,
        false,
      ),
    ).toMatchObject({ error: expect.stringContaining('in this group') })
    expect(
      validateScoreEntries(
        [{ playerId: 11, rawTimeMs: 30 }],
        'single',
        'score',
        participants,
        false,
      ),
    ).toMatchObject({ error: expect.stringContaining('rawScore only') })
  })

  it('accepts a failed time result but rejects it for score rounds', () => {
    const entry = [{ teamId: 20, isFailure: true }]
    expect(validateScoreEntries(entry, 'duo', 'time', new Set([20]), true)).toMatchObject({
      entries: [{ teamId: 20, isFailure: true }],
    })
    expect(validateScoreEntries(entry, 'duo', 'score', new Set([20]), false)).toMatchObject({
      error: expect.any(String),
    })
  })
})

describe('N/A time resolution', () => {
  it('uses the round override or snapshotted failure time and rejects missing or mismatched caps', () => {
    expect(getFailureTimeMs('{"failure_time_ms":90000}', '{}')).toBe(90000)
    expect(getFailureTimeMs('{"failure_time_ms":90000}', '{"failure_time_ms":120000}')).toBe(120000)
    expect(getFailureTimeMs('{"max_time_ms":90000}', '{}')).toBeNull()
    const entry = [{ playerId: 11, teamId: null, rawScore: null, rawTimeMs: null, isFailure: true, notes: null }]
    expect(resolveFailureTimes(entry, 90000)).toMatchObject({
      entries: [{ rawTimeMs: 90000, isFailure: true }],
    })
    expect(resolveFailureTimes(entry, null)).toMatchObject({ error: expect.any(String) })
    expect(resolveFailureTimes([{ ...entry[0], rawTimeMs: 60000 }], 90000))
      .toMatchObject({ error: expect.any(String) })
    expect(resolveStoredFailureTime(true, null, 90000)).toBe(90000)
    expect(resolveStoredFailureTime(false, null, 90000)).toBeNull()
    const ranked = rankResultsBySortKey(
      { scoreKind: 'time', winningMethod: 'lowest' },
      [
        { rawTimeMs: 10000 },
        { rawTimeMs: resolveStoredFailureTime(true, null, 90000) },
        { rawTimeMs: 30000 },
      ],
    )
    expect(ranked.map(({ rank }) => rank)).toEqual([1, 3, 2])
  })
})

describe('duo Joker accounting', () => {
  it('allocates the Joker to both teammates and requires a complete duo', () => {
    expect(jokerParticipantIds('duo', 7, [7, 9])).toEqual([7, 9])
    expect(jokerParticipantIds('duo', 7, [7])).toBeNull()
    expect(jokerParticipantIds('single', 7, [7, 9])).toEqual([7])
    expect(jokerParticipantIds('duo', 8, [7, 9])).toBeNull()
  })
})
