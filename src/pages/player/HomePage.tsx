import { Link } from 'react-router-dom'
import { useData, useMe, useT } from '../../app/context'
import { RoundInfoButton } from '../../components/RoundInfoCard'
import { ProgressBar } from '../../components/ui'
import {
  groupStatus,
  playerGroupId,
  playerRoundTitle,
  sortedRounds,
  tournamentProgress,
} from '../../shared/compute'
import { formatScore } from '../../shared/format'
import { timerKindFor } from '../../shared/gameTypes'
import type { RoundInfo } from '../../shared/model'
import { NextForYou } from './NextForYou'
import { isPublished, NotPublished, openPicker, roundState, useMyJoker } from './playerShared'

export default function HomePage() {
  const t = useT()
  const { s, loaded } = useData()
  const { player } = useMe()
  if (!loaded) return <p className="muted">{t('common.loading')}</p>
  if (!isPublished(s) || !s.tournament) return <NotPublished />
  const tournament = s.tournament
  const progress = tournamentProgress(s)
  const realTeams = s.teams.filter((team) => !team.isDummy).length
  const rounds = sortedRounds(s.rounds)

  return (
    <div className="stack">
      {!player && (
        <section className="card who-card">
          <h2>👋 {t('header.whoAreYou')}</h2>
          <p>{t('home.whoIntro')}</p>
          <div>
            <button className="button button-primary" onClick={openPicker} type="button">
              {t('header.pickName')}
            </button>
          </div>
        </section>
      )}
      {player && <NextForYou />}
      <section className="card summary-card">
        <p className="summary-counts">
          {t('home.summary', {
            players: s.players.length,
            teams: realTeams,
            groups: s.groups.length,
            rounds: s.rounds.length,
          })}
        </p>
        <div className="stack-sm">
          <span className="muted small">
            {t('home.progress', { confirmed: progress.confirmed, total: progress.total })}
          </span>
          <ProgressBar label={t('home.progressLabel')} max={progress.total} value={progress.confirmed} />
        </div>
        {tournament.jokerAllocationOpen && tournament.maxJokersPerPlayer > 0 && (
          <div className="row-between joker-open">
            <span>🃏 {t('home.jokersOpen', { n: tournament.maxJokersPerPlayer })}</span>
            <Link className="button button-secondary button-small" to="/jokers">
              {t('home.allocateJokers')}
            </Link>
          </div>
        )}
      </section>
      <section className="stack-sm">
        <h2>{t('nav.rounds')}</h2>
        {rounds.length === 0 ? (
          <p className="muted">{t('home.noRounds')}</p>
        ) : (
          <div className="round-list">
            {rounds.map((round) => (
              <RoundCard key={round.id} round={round} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function RoundCard({ round }: { round: RoundInfo }) {
  const t = useT()
  const { s, c } = useData()
  const { playerId } = useMe()
  const ranking = c.rankingById.get(round.id)
  const state = roundState(round, ranking)
  const myJoker = useMyJoker(round.id)
  const published = isPublished(s)
  const timer = round.status === 'active' && timerKindFor(round.ruleKind) !== null
  const viewOnly = state === 'completed' || state === 'cancelled' || !published
  const myGroup = playerId === null ? null : playerGroupId(s, playerId)
  const myGroupOpen =
    myGroup !== null &&
    s.roundGroups.some((rg) => rg.roundId === round.id && rg.groupId === myGroup) &&
    ['not_started', 'in_progress'].includes(groupStatus(s, round.id, myGroup))
  const scoreLink = !viewOnly && myGroupOpen ? `/rounds/${round.id}/score/${myGroup}` : `/rounds/${round.id}`

  const statusText =
    state === 'cancelled'
      ? t('status.cancelled')
      : state === 'completed'
        ? t('status.completed')
        : state === 'in_progress'
          ? t('home.inProgressCount', { d: ranking?.confirmedGroups ?? 0, n: ranking?.activeGroups ?? 0 })
          : t('status.not_started')

  return (
    <article className={`round-card round-${state}`}>
      <Link className="round-number" to={`/rounds/${round.id}`}>
        {round.roundNumber}
      </Link>
      <div className="round-card-body">
        <Link className="round-card-title" to={`/rounds/${round.id}`}>
          {playerRoundTitle(round)}
          {myJoker && <span className="joker-mark" title={t('common.jokerTooltip')}> 🃏</span>}
        </Link>
        <div className="round-card-meta">
          <span>🎱 {round.tableName}</span>
          {round.targetScore !== null && (
            <span>
              🎯 {t('home.target')}: {formatScore(round.targetScore)}
            </span>
          )}
        </div>
        <span className={`round-card-status status-${state}`}>{statusText}</span>
      </div>
      <div className="round-card-actions">
        <RoundInfoButton playerId={playerId} round={round} />
        {timer && (
          <Link className="button button-secondary button-small" to={`/rounds/${round.id}/timer`}>
            ⏱ {t('home.showTimer')}
          </Link>
        )}
        <Link className={`button button-small ${viewOnly ? 'button-secondary' : 'button-primary'}`} to={scoreLink}>
          {viewOnly ? t('home.viewScores') : t('home.enterScores')}
        </Link>
      </div>
    </article>
  )
}
