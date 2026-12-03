import { describe, expect, it } from 'vitest'
import { formatPoints, formatResult, formatScore, formatTime, medal, parseScoreInput } from './format'

describe('number formatting (comma decimals, dot thousands)', () => {
  it('formats points with up to two decimals', () => {
    expect(formatPoints(7.5)).toBe('7,5')
    expect(formatPoints(12)).toBe('12')
    expect(formatPoints(1234.25)).toBe('1.234,25')
  })

  it('formats scores with dot thousands and Score (M) millions', () => {
    expect(formatScore(1234567)).toBe('1.234.567')
    expect(formatScore(0)).toBe('0')
    expect(formatScore(12_345_678, { millions: true })).toBe('12,35')
    expect(formatScore(3_000_000, { millions: true })).toBe('3,00')
  })
})

describe('times', () => {
  it('formats m:ss and truncates milliseconds', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(65_999)).toBe('1:05')
    expect(formatTime(900_000)).toBe('15:00')
  })

  it('shows N/A for Not achieved and a dash for no value', () => {
    expect(formatTime(900_000, true)).toBe('N/A')
    expect(formatTime(null)).toBe('—')
    expect(formatResult('time', 900_000, true)).toBe('N/A')
    expect(formatResult('time', 61_000, false)).toBe('1:01')
    expect(formatResult('score', 1500, false)).toBe('1.500')
    expect(formatResult('score', null, false)).toBe('—')
  })
})

describe('parseScoreInput', () => {
  it('accepts digits with separators', () => {
    expect(parseScoreInput('1.234.567')).toBe(1234567)
    expect(parseScoreInput('1,234,567')).toBe(1234567)
    expect(parseScoreInput(" 12 345'678 ")).toBe(12345678)
    expect(parseScoreInput('0')).toBe(0)
  })

  it('rejects empty, negative, non-numeric and unsafe values', () => {
    expect(parseScoreInput('')).toBeNull()
    expect(parseScoreInput('-5')).toBeNull()
    expect(parseScoreInput('12a')).toBeNull()
    expect(parseScoreInput('99999999999999999999')).toBeNull()
  })
})

describe('medal', () => {
  it('only for the top three', () => {
    expect([1, 2, 3, 4, null].map(medal)).toEqual(['🥇', '🥈', '🥉', '', ''])
  })
})
