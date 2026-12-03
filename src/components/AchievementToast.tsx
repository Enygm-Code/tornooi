// In-app unlock toast (19): once per achievement per device, closes after 5 s.
import { useEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { setLocalValue, useData, useMe, useT } from '../app/context'
import { ACHIEVEMENT_DEFINITIONS } from '../shared/achievements'
import { AchievementIcon } from './AchievementIcon'
import { useLocalString } from '../pages/player/playerShared'
import '../styles/player.css'

export function seenKey(tournamentId: number, playerId: number) {
  return `tz-ach-seen-${tournamentId}-${playerId}`
}

/** Marks every current unlock of the player as seen on this device. */
export function markAllSeen(tournamentId: number, playerId: number, keys: readonly string[]) {
  setLocalValue(seenKey(tournamentId, playerId), JSON.stringify([...new Set(keys)]))
}

function parseSeen(raw: string | null): string[] | null {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

export function AchievementToast() {
  const t = useT()
  const { s, loaded } = useData()
  const { playerId } = useMe()
  const location = useLocation()
  const navigate = useNavigate()
  const tournamentId = s.tournament?.id ?? null
  const published = s.tournament?.status === 'published'
  const key = tournamentId !== null && playerId !== null ? seenKey(tournamentId, playerId) : 'tz-ach-seen-none'
  const seen = parseSeen(useLocalString(key))
  const mine = useMemo(
    () => (playerId === null ? [] : s.achievements.filter((a) => a.playerId === playerId).map((a) => a.key)),
    [s.achievements, playerId],
  )
  const onAchievementsPage = location.pathname.startsWith('/achievements')
  const active = loaded && published && tournamentId !== null && playerId !== null

  // First load for this device + player (or on the achievements page): everything counts as seen.
  useEffect(() => {
    if (!active || tournamentId === null || playerId === null) return
    if (seen === null || (onAchievementsPage && mine.some((k) => !seen.includes(k)))) {
      markAllSeen(tournamentId, playerId, [...(seen ?? []), ...mine])
    }
  }, [active, seen, onAchievementsPage, mine, tournamentId, playerId])

  const fresh = active && seen !== null && !onAchievementsPage ? mine.filter((k) => !seen.includes(k)) : []
  const freshSignature = fresh.join(',')
  const timer = useRef<number | null>(null)

  const close = () => {
    if (tournamentId !== null && playerId !== null) markAllSeen(tournamentId, playerId, [...(seen ?? []), ...mine])
  }
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })

  // Auto-close after 5 s; the timer restarts when another unlock arrives.
  useEffect(() => {
    if (!freshSignature) return
    timer.current = window.setTimeout(() => closeRef.current(), 5000)
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [freshSignature])

  if (fresh.length === 0) return null
  const names = fresh
    .map((k) => ACHIEVEMENT_DEFINITIONS.find((a) => a.key === k)?.name)
    .filter((n): n is NonNullable<typeof n> => !!n)
  return (
    <div className="achievement-toast" role="status">
      <div className="achievement-toast-icons">
        {fresh.slice(0, 3).map((k) => (
          <AchievementIcon achievementKey={k} key={k} size={44} />
        ))}
      </div>
      <div className="achievement-toast-text">
        <b>{fresh.length === 1 ? t('achievements.toastOne') : t('achievements.toastMany', { n: fresh.length })}</b>
        <span>{names.slice(0, 4).join(', ')}{names.length > 4 ? ' …' : ''}</span>
      </div>
      <div className="achievement-toast-actions">
        <button
          className="button button-primary button-small"
          onClick={() => {
            close()
            navigate('/achievements')
          }}
          type="button"
        >
          {t('achievements.view')}
        </button>
        <button aria-label={t('common.close')} className="icon-button" onClick={close} type="button">
          ✕
        </button>
      </div>
    </div>
  )
}
