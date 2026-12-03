import { achievements } from './achievements'
import { comments } from './comments'
import { common } from './common'
import { home } from './home'
import { jokers } from './jokers'
import { next } from './next'
import { overview } from './overview'
import { profile } from './profile'
import { round } from './round'
import { roundInfo } from './roundInfo'
import { score } from './score'
import { standings } from './standings'
import { timers } from './timers'
import type { Dict, Lang } from './types'

export type { Dict, Lang }

export const DICTIONARIES: Readonly<Record<string, Dict>> = {
  common,
  home,
  round,
  score,
  standings,
  overview,
  jokers,
  comments,
  profile,
  achievements,
  timers,
  next,
  roundInfo,
}

const merged: Record<Lang, Record<string, string>> = { en: {}, nl: {} }
for (const dict of Object.values(DICTIONARIES)) {
  Object.assign(merged.en, dict.en)
  Object.assign(merged.nl, dict.nl)
}

export type TParams = Readonly<Record<string, string | number>>
export type TFunction = (key: string, params?: TParams) => string

/** Looks up a key (falls back to English, then to the key) and fills {placeholders}. */
export function translate(lang: Lang, key: string, params?: TParams): string {
  const text = merged[lang][key] ?? merged.en[key] ?? key
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  )
}
