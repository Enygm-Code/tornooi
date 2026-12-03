import { useState } from 'react'
import { useData, useMe, useT } from '../../app/context'
import { Glyph, Points, RankCell, Tabs, TeamWithMembers } from '../../components/ui'
import { lookups, sortedRounds, type StandingRow } from '../../shared/compute'
import type { RoundInfo } from '../../shared/model'
import { isPublished, NotPublished, PageTitle } from './playerShared'

type View = 'allround' | 'bestSingle' | 'bestTeam'

export default function StandingsPage() {
  const t = useT()
  const { s, loaded } = useData()
  const { playerId } = useMe()
  const [view, setView] = useState<View>('allround')
  const [perRound, setPerRound] = useState(false)
  if (!loaded) return <p className="muted">{t('common.loading')}</p>
  if (!isPublished(s)) return <NotPublished />
  const l = lookups(s)
  const rows = s.standings[view]
  const rounds: RoundInfo[] = sortedRounds(s.rounds).filter((r) =>
    view === 'bestSingle' ? r.playType === 'single' : view === 'bestTeam' ? r.playType === 'duo' : true,
  )

  function name(row: StandingRow) {
    if (row.kind === 'team' || row.kind === 'dummy') {
      return (
        <span className="standing-name">
          <TeamWithMembers players={s.players} team={l.teamById.get(row.id)} />
          {row.kind === 'dummy' && <span className="muted small"> {t('standings.dummyLabel')}</span>}
        </span>
      )
    }
    const team = row.teamId !== null ? l.teamById.get(row.teamId) : undefined
    return (
      <span className="standing-name">
        <span className="standing-player">
          <Glyph iconKey={row.iconKey} /> {row.name}
        </span>
        {team && <span className="muted small">{team.name}</span>}
      </span>
    )
  }

  return (
    <div className="stack">
      <PageTitle>{t('nav.standings')}</PageTitle>
      <Tabs
        label={t('nav.standings')}
        onChange={setView}
        tabs={[
          { value: 'allround', label: t('standings.allround') },
          { value: 'bestSingle', label: t('standings.bestSingle') },
          { value: 'bestTeam', label: t('standings.bestTeam') },
        ]}
        value={view}
      />
      <p className="muted">{t(`standings.explain.${view}`)}</p>
      <div className="row-between">
        <p className="small muted">{t('standings.legend')}</p>
        <label className="check">
          <input checked={perRound} onChange={(event) => setPerRound(event.target.checked)} type="checkbox" />
          {t('standings.perRound')}
        </label>
      </div>
      <div className="card standings-card">
        {rows.length === 0 ? (
          <p className="muted">{t('standings.empty')}</p>
        ) : (
          <div className="table-wrap">
            <table className="data standings-table">
              <thead>
                <tr>
                  <th className="sticky-col col-rank">#</th>
                  <th className="sticky-col-2 col-name">{view === 'bestTeam' ? t('common.team') : t('common.player')}</th>
                  <th className="num">{t('common.points')}</th>
                  <th className="num" title={t('common.joker')}>
                    🃏
                  </th>
                  {perRound &&
                    rounds.map((round) => (
                      <th className={`num${round.status === 'cancelled' ? ' text-bad' : ''}`} key={round.id} title={round.gameTypeName}>
                        R{round.roundNumber}
                        {round.status === 'cancelled' ? ' ✕' : ''}
                      </th>
                    ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const mine = view !== 'bestTeam' && row.kind === 'player' && row.id === playerId
                  return (
                    <tr className={row.kind === 'dummy' ? 'dummy-row' : mine ? 'highlight' : undefined} key={row.key}>
                      <td className="sticky-col col-rank">{row.kind === 'dummy' ? '' : <RankCell rank={row.rank} />}</td>
                      <td className="sticky-col-2 col-name">{name(row)}</td>
                      <td className="num">
                        <Points value={row.total} />
                      </td>
                      <td className="num">{row.jokersUsed > 0 ? row.jokersUsed : ''}</td>
                      {perRound &&
                        rounds.map((round) => {
                          const cell = row.cells[round.id]
                          return (
                            <td className="num" key={round.id}>
                              {cell ? <Points joker={cell.joker} value={cell.points} /> : <span className="muted">·</span>}
                            </td>
                          )
                        })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
