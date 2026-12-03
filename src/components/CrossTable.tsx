import { useMemo, useState } from 'react'
import { useData, useLang, useT } from '../app/context'
import {
  failureTimeMs,
  groupHasDummy,
  groupParticipants,
  groupStatus,
  lookups,
  sortedGroups,
  sortedRounds,
  type Participant,
} from '../shared/compute'
import { formatResult } from '../shared/format'
import { PLAY_TYPE_LABELS, SETUP_SHORT } from '../shared/gameTypes'
import type { GroupStatus, ResultInfo, RoundInfo, StateSnapshot } from '../shared/model'
import { RoundInfoButton } from './RoundInfoCard'
import { JokerMark, Pill, ProgressBar, StatusPill, TeamBadge } from './ui'
import '../styles/score.css'

const STATUSES: GroupStatus[] = ['not_started', 'in_progress', 'confirmed', 'cancelled']

export function resultFor(s: StateSnapshot, roundId: number, groupId: number, p: Participant): ResultInfo | undefined {
  return lookups(s)
    .resultsOf(roundId, groupId)
    .find((r) => (p.kind === 'team' ? r.kind === 'team' && r.teamId === p.id : r.kind === 'player' && r.playerId === p.id))
}

/**
 * The cross-table (rows = rounds, one column per group) with Group and Status filters.
 * With onOpenCell, clicking a group cell (or Enter/Space) opens score entry.
 */
export function CrossTable({ onOpenCell }: { onOpenCell?: (roundId: number, groupId: number) => void }) {
  const t = useT()
  const lang = useLang()
  const { s, c } = useData()
  const [groupFilter, setGroupFilter] = useState<number | 'all'>('all')
  const [statusFilter, setStatusFilter] = useState<GroupStatus | 'all'>('all')
  const groups = useMemo(() => sortedGroups(s.groups), [s.groups])
  const rounds = useMemo(() => sortedRounds(s.rounds), [s.rounds])
  const shownGroups = groupFilter === 'all' ? groups : groups.filter((g) => g.id === groupFilter)
  const shownRounds =
    statusFilter === 'all'
      ? rounds
      : rounds.filter((r) => shownGroups.some((g) => groupStatus(s, r.id, g.id) === statusFilter))

  if (rounds.length === 0) return <p className="muted">{t('ct.noRounds')}</p>
  if (groups.length === 0) return <p className="muted">{t('ct.noGroups')}</p>

  return (
    <div className="cross-table-wrap">
      <div className="row cross-filters">
        <label className="field">
          <span className="field-label">{t('ct.filterGroup')}</span>
          <select
            onChange={(event) => setGroupFilter(event.target.value === 'all' ? 'all' : Number(event.target.value))}
            value={groupFilter}
          >
            <option value="all">{t('ct.allGroups')}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t('ct.filterStatus')}</span>
          <select
            onChange={(event) => setStatusFilter(event.target.value as GroupStatus | 'all')}
            value={statusFilter}
          >
            <option value="all">{t('ct.allStatuses')}</option>
            {STATUSES.map((st) => (
              <option key={st} value={st}>
                {t(`status.${st}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="table-wrap">
        <table className="data cross-table">
          <thead>
            <tr>
              <th className="sticky-col">#</th>
              <th>{t('ct.general')}</th>
              {shownGroups.map((g) => (
                <th key={g.id}>{g.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shownRounds.map((round) => {
              const ranking = c.rankingById.get(round.id)
              const cancelled = round.status === 'cancelled'
              return (
                <tr className={cancelled ? 'dimmed' : undefined} key={round.id}>
                  <td className="sticky-col cross-num">{round.roundNumber}</td>
                  <td className="cross-general">
                    <div className="row cross-gt">
                      <b>{round.gameTypeName}</b>
                      <RoundInfoButton round={round} />
                    </div>
                    <div className="muted small">{round.tableName}</div>
                    <div className="muted small">
                      {PLAY_TYPE_LABELS[round.playType][lang]} · {SETUP_SHORT[round.tableGameSetup]}
                    </div>
                    {ranking?.millions && <div className="small accent-text">{t('ct.millions')}</div>}
                    {cancelled && <Pill tone="bad">{t('ct.roundCancelled')}</Pill>}
                  </td>
                  {shownGroups.map((g) => (
                    <GroupCell
                      dimmed={statusFilter !== 'all' && groupStatus(s, round.id, g.id) !== statusFilter}
                      groupId={g.id}
                      key={g.id}
                      millions={ranking?.millions ?? false}
                      onOpen={onOpenCell}
                      round={round}
                    />
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function GroupCell({
  round,
  groupId,
  millions,
  dimmed,
  onOpen,
}: {
  round: RoundInfo
  groupId: number
  millions: boolean
  dimmed: boolean
  onOpen?: (roundId: number, groupId: number) => void
}) {
  const t = useT()
  const { s } = useData()
  const l = lookups(s)
  const status = groupStatus(s, round.id, groupId)
  const participants = groupParticipants(s, round, groupId)
  const jokers = l.jokersOf(round.id)
  const failure = failureTimeMs(round)
  const lines = participants.map((p) => {
    const result = resultFor(s, round.id, groupId, p)
    const value =
      round.measurement === 'time' ? result?.rawTimeMs ?? (result?.isFailure ? failure : null) : result?.rawScore ?? null
    const joker = jokers.some((j) => p.playerIds.includes(j.playerId) && (p.kind === 'player' || j.teamId !== null))
    return { p, result, value, joker }
  })
  const entered = lines.filter((line) => line.result).length
  const dummy = groupHasDummy(s, groupId)
  const dummyTeam = l.dummyTeam
  const interactive = !!onOpen
  const open = () => onOpen?.(round.id, groupId)
  return (
    <td
      aria-label={interactive ? t('ct.openScores', { n: round.roundNumber }) : undefined}
      className={`cross-cell${interactive ? ' cross-cell-click' : ''}${dimmed ? ' dimmed' : ''}`}
      onClick={interactive ? open : undefined}
      onKeyDown={
        interactive
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                open()
              }
            }
          : undefined
      }
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
    >
      <div className="row-between cross-cell-head">
        <StatusPill status={status} />
        <span className="muted small">
          {entered}/{participants.length}
        </span>
      </div>
      <ul className="cross-lines">
        {lines.map(({ p, result, value, joker }) => {
          const team = p.teamId !== null ? l.teamById.get(p.teamId) : undefined
          const name =
            p.kind === 'team'
              ? p.playerIds.map((id) => l.playerById.get(id)?.name ?? '').join(' & ')
              : l.playerById.get(p.id)?.name ?? ''
          return (
            <li key={`${p.kind}${p.id}`}>
              <span className="cross-who">
                {team && <TeamBadge showName={p.kind === 'team'} size="sm" team={team} />}
                <span className="cross-name">{name}</span>
                {joker && <JokerMark title={t('common.jokerTooltip')} />}
              </span>
              <span className="cross-value">
                {result ? formatResult(round.measurement, value, result.isFailure, millions) : '—'}
              </span>
            </li>
          )
        })}
        {dummy && dummyTeam && (
          <li className="cross-dummy">
            <span className="cross-who">
              <TeamBadge size="sm" team={dummyTeam} />
            </span>
            <span className="cross-value">
              {status === 'confirmed' && round.status === 'active' ? t('common.dummiesPoints') : '—'}
            </span>
          </li>
        )}
      </ul>
      <ProgressBar max={participants.length} value={entered} />
    </td>
  )
}
