// Small helpers shared by the player pages.
import { useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useData, useMe, useT } from '../../app/context'
import { Glyph, TeamWithMembers } from '../../components/ui'
import { lookups, type RoundRanking } from '../../shared/compute'
import type { RoundInfo, StateSnapshot } from '../../shared/model'

export const OPEN_PICKER_EVENT = 'tornooi:open-picker'

/** Opens the "Who are you?" picker in the header. */
export function openPicker() {
  window.dispatchEvent(new CustomEvent(OPEN_PICKER_EVENT))
}

function subscribe(listener: () => void) {
  window.addEventListener('storage', listener)
  window.addEventListener('tornooi:local-change', listener)
  return () => {
    window.removeEventListener('storage', listener)
    window.removeEventListener('tornooi:local-change', listener)
  }
}

/** Reads a localStorage value and re-renders when it changes (this tab or another). */
export function useLocalString(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => {
      try {
        return window.localStorage.getItem(key)
      } catch {
        return null
      }
    },
    () => null,
  )
}

export function isPublished(s: StateSnapshot): boolean {
  return s.tournament?.status === 'published'
}

/** "There is no published tournament yet" block. */
export function NotPublished() {
  const t = useT()
  return (
    <div className="card player-empty">
      <span aria-hidden="true" className="player-empty-icon">
        🏆
      </span>
      <p>{t('common.notPublished')}</p>
    </div>
  )
}

/** "Choose your name first" with a button that opens the picker. */
export function ChooseNameCard({ children }: { children?: ReactNode }) {
  const t = useT()
  return (
    <div className="card player-empty">
      <span aria-hidden="true" className="player-empty-icon">
        👋
      </span>
      <p>{t('common.chooseName')}</p>
      {children}
      <button className="button button-primary" onClick={openPicker} type="button">
        {t('header.pickName')}
      </button>
    </div>
  )
}

/** Name of a participant: a player (with icon) or a team (badge + members). */
export function ParticipantName({ kind, id, meId }: { kind: 'player' | 'team'; id: number; meId: number | null }) {
  const { s } = useData()
  const l = lookups(s)
  if (kind === 'team') {
    return <TeamWithMembers highlightPlayerId={meId} players={s.players} team={l.teamById.get(id)} />
  }
  const player = l.playerById.get(id)
  const icon = player?.iconKey ?? l.teamByPlayer.get(id)?.iconKey ?? null
  return (
    <span className={`participant-name${id === meId ? ' me' : ''}`}>
      <Glyph iconKey={icon} /> {player?.name ?? ''}
    </span>
  )
}

export type RoundState = 'cancelled' | 'completed' | 'in_progress' | 'not_started'

export function roundState(round: RoundInfo, ranking: RoundRanking | undefined): RoundState {
  if (round.status === 'cancelled') return 'cancelled'
  if (ranking?.allConfirmed) return 'completed'
  if (ranking && (ranking.confirmedGroups > 0 || ranking.inProgressGroups > 0)) return 'in_progress'
  return 'not_started'
}

/** True when the player has a Joker on the round. */
export function useMyJoker(roundId: number): boolean {
  const { s } = useData()
  const { playerId } = useMe()
  return playerId !== null && s.jokers.some((j) => j.roundId === roundId && j.playerId === playerId)
}

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-title">
      <h1>{children}</h1>
      {actions && <div className="page-title-actions">{actions}</div>}
    </div>
  )
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link className="back-link" to={to}>
      ← {children}
    </Link>
  )
}
