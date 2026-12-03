import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useData, useMe, useT } from '../../app/context'
import { RoundInfoButton } from '../../components/RoundInfoCard'
import { JokerMark, Pill, Points, RankCell, StatusPill, TeamBadge } from '../../components/ui'
import {
  groupHasDummy,
  groupParticipants,
  lookups,
  playerGroupId,
  playerRoundTitle,
  type RoundEntry,
  type RoundRanking,
} from '../../shared/compute'
import { formatResult } from '../../shared/format'
import { timerKindFor } from '../../shared/gameTypes'
import type { RoundInfo } from '../../shared/model'
import { BackLink, isPublished, NotPublished, PageTitle, ParticipantName } from './playerShared'

export default function RoundPage() {
  const t = useT()
  const { roundId } = useParams()
  const { s, c, loaded } = useData()
  const { playerId } = useMe()
  const [showAll, setShowAll] = useState(false)
  if (!loaded) return <p className="muted">{t('common.loading')}</p>
  if (!isPublished(s)) return <NotPublished />
  const round = s.rounds.find((r) => String(r.id) === roundId)
  const ranking = round ? c.rankingById.get(round.id) : undefined
  if (!round || !ranking) {
    return (
      <div className="stack">
        <BackLink to="/">{t('nav.rounds')}</BackLink>
        <p className="card">{t('round.notFound')}</p>
      </div>
    )
  }
  const l = lookups(s)
  const groups = l.roundGroupsOf(round.id)
  const myGroupId = playerId === null ? null : playerGroupId(s, playerId)
  const myGroupPlays = myGroupId !== null && groups.some((rg) => rg.groupId === myGroupId)
  const onlyMine = playerId !== null && groups.length > 1 && myGroupPlays && !showAll
  const visible = onlyMine ? groups.filter((rg) => rg.groupId === myGroupId) : groups
  const myGroupName = s.groups.find((g) => g.id === myGroupId)?.name ?? ''
  const timer = round.status === 'active' && timerKindFor(round.ruleKind) !== null

  return (
    <div className="stack">
      <BackLink to="/">{t('nav.rounds')}</BackLink>
      <PageTitle
        actions={
          <>
            {timer && (
              <Link className="button button-secondary button-small" to={`/rounds/${round.id}/timer`}>
                ⏱ {t('home.showTimer')}
              </Link>
            )}
            <RoundInfoButton label={`ℹ️ ${t('round.info')}`} playerId={playerId} round={round} />
          </>
        }
      >
        {t('common.roundN', { n: round.roundNumber })}: {playerRoundTitle(round)}
      </PageTitle>
      {round.status === 'cancelled' && <p className="notice notice-bad">{t('round.cancelledNotice')}</p>}

      <section className="stack-sm">
        <div className="row-between">
          <h2>{onlyMine ? t('round.yourGroup', { group: myGroupName }) : t('round.groups')}</h2>
          {playerId !== null && groups.length > 1 && myGroupPlays && (
            <button className="button button-secondary button-small" onClick={() => setShowAll(!showAll)} type="button">
              {onlyMine ? t('round.showAll', { n: groups.length }) : t('round.onlyMine')}
            </button>
          )}
        </div>
        <div className="group-cards">
          {visible.map((rg) => (
            <GroupCard groupId={rg.groupId} key={rg.groupId} ranking={ranking} round={round} />
          ))}
        </div>
      </section>

      <section className="card">
        <header className="card-head">
          <h2>{t('round.ranking')}</h2>
          {ranking.provisional && <Pill tone="warn">{t('common.provisional')}</Pill>}
        </header>
        {round.status === 'cancelled' ? (
          <p className="muted">{t('round.cancelledNoPoints')}</p>
        ) : (
          <RankingTable meId={playerId} ranking={ranking} round={round} />
        )}
      </section>
    </div>
  )
}

function entryFor(ranking: RoundRanking, kind: 'player' | 'team', id: number, groupId: number): RoundEntry | undefined {
  return ranking.entries.find((e) => e.kind === kind && e.id === id && e.groupId === groupId)
}

function GroupCard({ round, ranking, groupId }: { round: RoundInfo; ranking: RoundRanking; groupId: number }) {
  const t = useT()
  const { s } = useData()
  const { playerId } = useMe()
  const l = lookups(s)
  const rg = l.roundGroup(round.id, groupId)
  const group = s.groups.find((g) => g.id === groupId)
  if (!rg || !group) return null
  const participants = groupParticipants(s, round, groupId)
  const canEnter = isPublished(s) && round.status === 'active' && (rg.status === 'not_started' || rg.status === 'in_progress')
  const dummy = groupHasDummy(s, groupId) ? l.dummyTeam : undefined
  return (
    <article className={`card group-card${groupId === playerGroupIdOf(s, playerId) ? ' my-group' : ''}`}>
      <header className="card-head">
        <h3>{group.name}</h3>
        <StatusPill status={rg.status} />
      </header>
      <ul className="participant-list">
        {participants.map((p) => {
          const entry = entryFor(ranking, p.kind, p.id, groupId)
          const mine = playerId !== null && p.playerIds.includes(playerId)
          return (
            <li className={mine ? 'me-row' : undefined} key={`${p.kind}${p.id}`}>
              <ParticipantName id={p.id} kind={p.kind} meId={playerId} />
              <span className="participant-result">
                {entry ? formatResult(round.measurement, entry.value, entry.isFailure, ranking.millions) : '—'}
              </span>
              <span className="participant-points">
                {entry?.counted ? <Points joker={entry.joker} value={entry.points} /> : entry?.joker ? <JokerMark /> : null}
              </span>
            </li>
          )
        })}
        {dummy && (
          <li className="dummy-line">
            <TeamBadge size="sm" team={dummy} />
            <span />
            <span className="participant-points">{rg.status === 'confirmed' ? t('common.dummiesPoints') : ''}</span>
          </li>
        )}
      </ul>
      {canEnter && (
        <Link className="button button-primary" to={`/rounds/${round.id}/score/${groupId}`}>
          {rg.status === 'in_progress' ? t('round.continueScores') : t('home.enterScores')}
        </Link>
      )}
    </article>
  )
}

function playerGroupIdOf(s: Parameters<typeof playerGroupId>[0], playerId: number | null) {
  return playerId === null ? null : playerGroupId(s, playerId)
}

function RankingTable({ round, ranking, meId }: { round: RoundInfo; ranking: RoundRanking; meId: number | null }) {
  const t = useT()
  const rows = ranking.entries.filter((e) => e.counted && e.rank !== null)
  if (rows.length === 0) return <p className="muted">{t('round.noResults')}</p>
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            <th>#</th>
            <th>{round.playType === 'duo' ? t('common.team') : t('common.player')}</th>
            <th className="num">{t('common.result')}</th>
            <th className="num">{t('common.points')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((entry) => (
            <tr className={meId !== null && entry.playerIds.includes(meId) ? 'highlight' : undefined} key={`${entry.kind}${entry.id}`}>
              <td>
                <RankCell rank={entry.rank} />
              </td>
              <td>
                <ParticipantName id={entry.id} kind={entry.kind} meId={meId} />
                {entry.joker && <JokerMark title={t('common.jokerTooltip')} />}
              </td>
              <td className="num">{formatResult(round.measurement, entry.value, entry.isFailure, ranking.millions)}</td>
              <td className="num">
                <Points joker={entry.joker} value={entry.points} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
