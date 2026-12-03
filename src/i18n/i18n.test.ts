import { describe, expect, it } from 'vitest'
import { DICTIONARIES, translate } from './index'

describe('translations', () => {
  it('has a Dutch translation for every English key', () => {
    const missing: string[] = []
    for (const [area, dict] of Object.entries(DICTIONARIES)) {
      for (const key of Object.keys(dict.en)) {
        if (!dict.nl[key]?.trim()) missing.push(`${area}: ${key}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('has no Dutch keys without an English original', () => {
    const extra: string[] = []
    for (const [area, dict] of Object.entries(DICTIONARIES)) {
      for (const key of Object.keys(dict.nl)) if (!(key in dict.en)) extra.push(`${area}: ${key}`)
    }
    expect(extra).toEqual([])
  })

  it('keeps the same placeholders in both languages', () => {
    const mismatched: string[] = []
    const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')
    for (const [area, dict] of Object.entries(DICTIONARIES)) {
      for (const [key, en] of Object.entries(dict.en)) {
        const nl = dict.nl[key]
        if (nl !== undefined && names(en) !== names(nl)) mismatched.push(`${area}: ${key}`)
      }
    }
    expect(mismatched).toEqual([])
  })

  it('never calls a Table "tafel" in Dutch', () => {
    const offenders: string[] = []
    for (const [area, dict] of Object.entries(DICTIONARIES)) {
      for (const [key, text] of Object.entries(dict.nl)) if (/tafel/i.test(text)) offenders.push(`${area}: ${key}`)
    }
    expect(offenders).toEqual([])
  })

  it('fills placeholders', () => {
    expect(translate('en', 'common.roundN', { n: 3 })).toBe('Round 3')
    expect(translate('nl', 'common.roundN', { n: 3 })).toBe('Ronde 3')
    expect(translate('nl', 'missing.key')).toBe('missing.key')
  })
})
