import { useState } from 'react'
import { useAction, useData, useMe, useT } from '../../app/context'
import { RoundInfoButton } from '../../components/RoundInfoCard'
import { Pill } from '../../components/ui'
import { api } from '../../lib/api'
import {
  effectiveSettings,
  jokerBlockReason,
  playerJokerRounds,
  playerRoundTitle,
  sortedRounds,
  teammateOf,
} from '../../shared/compute'
import { formatScore } from '../../shared/format'
import type { RoundInfo } from '../../shared/model'
import { isPublished, NotPublished, PageTitle } from './playerShared'

export default function JokersPage() {
  const t = useT()
  const { s, loaded } = useData()
  const { playerId, setPlayerId } = useMe()
  const { busy, run } = useAction()
  // The draft is kept per player and survives background refreshes.
  const [draft, setDraft] = useState<{ playerId: number; rounds: number[] } | null>(null)
  if (!loaded) return <p className="muted">{t('common.loading')}</p>
  if (!isPublished(s) || !s.tournament) return <NotPublished />
  const tournament = s.tournament
  const max = tournament.maxJokersPerPlayer
  const open = tournament.jokerAllocationOpen
  const players = [...s.players].sort((a, b) => a.name.localeCompare(b.name))

  const picker = (
    <label className="field jokers-who">
      <span className="field-label">{t('header.whoAreYou')}</span>
      <select onChange={(event) => setPlayerId(event.target.value ? Number(event.target.value) : null)} value={playerId ?? ''}>
        <option value="">{t('header.pickName')}</option>
        {players.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  )

  const intro = (
    <div className="stack-sm">
      <PageTitle>{t('nav.jokers')}</PageTitle>
      <p>{t('jokers.intro', { n: max })}</p>
      {picker}
    </div>
  )
  if (max === 0) {
    return (
      <div className="stack">
        {intro}
        <p className="notice">{t('jokers.notUsed')}</p>
      </div>
    )
  }
  if (playerId === null) return <div className="stack">{intro}</div>

  const saved = playerJokerRounds(s, playerId)
  const selected = draft && draft.playerId === playerId ? draft.rounds : saved
  const dirty = draft !== null && draft.playerId === playerId
  const selectedSet = new Set(selected)
  const roundById = new Map(s.rounds.map((r) => [r.id, r]))
  const mate = teammateOf(s, playerId)
  // Teammate count includes unsaved Duo choices: their Single Jokers + my selected Duo rounds.
  const mateRounds = mate
    ? new Set([
        ...playerJokerRounds(s, mate.id).filter((id) => roundById.get(id)?.playType === 'single'),
        ...selected.filter((id) => roundById.get(id)?.playType === 'duo'),
      ])
    : new Set<number>()
  const used = selected.length
  const rounds = sortedRounds(s.rounds)

  function toggle(round: RoundInfo, checked: boolean) {
    const next = checked ? [...selected, round.id] : selected.filter((id) => id !== round.id)
    setDraft({ playerId: playerId as number, rounds: next })
  }

  function reasonFor(round: RoundInfo): string | null {
    const checked = selectedSet.has(round.id)
    const block = jokerBlockReason(s, playerId as number, round)
    if (block === 'cancelled') return t('jokers.reason.cancelled')
    if (block === 'not_allowed') return t('jokers.reason.notAllowed')
    if (block === 'started') return saved.includes(round.id) ? t('jokers.reason.locked') : t('jokers.reason.started')
    if (block === 'need_team') return t('jokers.reason.needTeam')
    if (!checked && round.playType === 'duo' && mate && !mateRounds.has(round.id) && mateRounds.size >= max) {
      return t('jokers.reason.mateLimit', { name: mate.name, n: max })
    }
    return null
  }

  function goal(round: RoundInfo): string | null {
    if (round.targetScore !== null) return `${t('jokers.target')}: ${formatScore(round.targetScore)}`
    const settings = effectiveSettings(round)
    if (round.ruleKind === 'start_mission' && typeof settings.mission_name === 'string' && settings.mission_name) {
      return `${t('jokers.mission')}: ${settings.mission_name}`
    }
    if (round.ruleKind === 'start_multiball' && typeof settings.multiball_name === 'string' && settings.multiball_name) {
      return `Multiball: ${settings.multiball_name}`
    }
    return null
  }

  return (
    <div className="stack">
      {intro}
      {!open && <p className="notice notice-warn">{t('jokers.closed')}</p>}
      <div className="row">
        <Pill tone={used >= max ? 'warn' : 'accent'}>{t('jokers.used', { n: used, max })}</Pill>
        <Pill tone="neutral">{t('jokers.left', { n: Math.max(0, max - used) })}</Pill>
        {mate && <Pill tone="info">{t('jokers.mateUsed', { name: mate.name, n: mateRounds.size, max })}</Pill>}
      </div>
      <ul className="card joker-list">
        {rounds.map((round) => {
          const checked = selectedSet.has(round.id)
          const reason = reasonFor(round)
          const limitReached = !checked && used >= max
          const disabled = !open || busy || reason !== null || limitReached
          const goalText = goal(round)
          return (
            <li className={`joker-line${disabled ? ' disabled' : ''}`} key={round.id}>
              <label className="joker-check-label">
                <input
                  checked={checked}
                  disabled={disabled}
                  onChange={(event) => toggle(round, event.target.checked)}
                  type="checkbox"
                />
                <span className="joker-line-text">
                  <b>
                    R{round.roundNumber} {playerRoundTitle(round)}
                  </b>
                  {round.playType === 'duo' && mate && <span className="muted"> {t('jokers.alsoFor', { name: mate.name })}</span>}
                  <span className="joker-line-meta">
                    <span>🎱 {round.tableName}</span>
                    {goalText && <span className="accent-text">{goalText}</span>}
                  </span>
                  {reason && <span className="joker-reason">{reason}</span>}
                </span>
              </label>
              <RoundInfoButton playerId={playerId} round={round} />
            </li>
          )
        })}
      </ul>
      {open && (
        <div className="form-actions">
          <button className="button button-secondary" disabled={!dirty || busy} onClick={() => setDraft(null)} type="button">
            {t('jokers.undo')}
          </button>
          <button
            className="button button-primary"
            disabled={!dirty || busy}
            onClick={() =>
              void run(() => api.setPlayerJokers(playerId, selected), t('jokers.saved')).then((result) => {
                if (result) setDraft(null)
              })
            }
            type="button"
          >
            {busy ? '…' : t('jokers.save')}
          </button>
        </div>
      )}
    </div>
  )
}
