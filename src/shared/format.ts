// Number, time and date formatting (21.3): comma decimals, dot thousands,
// m:ss times, N/A for "Not achieved", Score (M) for millions.
import { formatPoints, formatScore, formatTime } from './domainRules'

export { formatPoints, formatScore, formatTime }

/** A raw round result as text. */
export function formatResult(
  measurement: 'score' | 'time',
  value: number | null,
  isFailure: boolean,
  millions = false,
): string {
  if (measurement === 'time') {
    if (isFailure) return 'N/A'
    return value === null ? '—' : formatTime(value)
  }
  return value === null ? '—' : formatScore(value, { millions })
}

/** Parses a score typed with optional separators (spaces, dots, commas, apostrophes). */
export function parseScoreInput(text: string): number | null {
  const cleaned = text.replace(/[\s.,'’]/g, '')
  if (!/^\d+$/.test(cleaned)) return null
  const value = Number(cleaned)
  return Number.isSafeInteger(value) ? value : null
}

export function medal(rank: number | null | undefined): string {
  return rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : ''
}

const pad = (n: number) => String(n).padStart(2, '0')

/** dd/mm hh:mm in local time. */
export function formatDayTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** hh:mm in local time. */
export function formatClock(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** dd/mm/yyyy hh:mm in local time. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** "just now" under 45 s, then rounded minutes, hours and days. */
export function timeAgo(iso: string, now: number, lang: 'en' | 'nl' = 'en'): string {
  const seconds = Math.max(0, (now - new Date(iso).getTime()) / 1000)
  if (seconds < 45) return lang === 'nl' ? 'net nu' : 'just now'
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return lang === 'nl' ? `${minutes} min geleden` : `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return lang === 'nl' ? `${hours} uur geleden` : `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.round(hours / 24)
  return lang === 'nl' ? `${days} dag${days === 1 ? '' : 'en'} geleden` : `${days} day${days === 1 ? '' : 's'} ago`
}
