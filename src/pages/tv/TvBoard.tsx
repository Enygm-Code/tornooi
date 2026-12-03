// The TV standings grid: frozen columns (rank, icon, name, points), then three
// fixed-width columns per round. Updated in place; rows that change order slide
// to their new place (FLIP, 0.9 s) and get ▲n / ▼n badges.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { lookups, shortRoundName, sortedRounds, type RoundRanking, type StandingRow } from '../../shared/compute'
import { formatPoints, formatResult } from '../../shared/format'
import type { RoundInfo, StateSnapshot, TvConfig, TvView } from '../../shared/model'
import { Glyph } from '../../components/ui'

interface Badge {
  delta: number
  id: number
}

function roundsForView(rounds: readonly RoundInfo[], view: TvView): RoundInfo[] {
  return sortedRounds(rounds).filter(
    (r) => view === 'allround' || (view === 'best_single' ? r.playType === 'single' : r.playType === 'duo'),
  )
}

/** The round that must be the rightmost visible round column. */
function targetRoundId(
  rounds: readonly RoundInfo[],
  rankingById: Map<number, RoundRanking>,
  config: TvConfig,
): number | null {
  if (rounds.length === 0) return null
  if (config.scrollMode === 'far_right') return rounds[rounds.length - 1].id
  if (config.scrollMode === 'round' && config.scrollRoundId !== null) {
    const all = rounds
    const exact = all.find((r) => r.id === config.scrollRoundId)
    if (exact) return exact.id
    // Not in this view: the closest earlier round of the view.
    return null
  }
  const confirmed = rounds.filter(
    (r) => r.status !== 'cancelled' && (rankingById.get(r.id)?.confirmedGroups ?? 0) > 0,
  )
  return confirmed.length ? confirmed[confirmed.length - 1].id : null
}

export function TvBoard({
  s,
  view,
  rows,
  rankingById,
  config,
  viewKey,
  reducedMotion,
}: {
  s: StateSnapshot
  view: TvView
  rows: StandingRow[]
  rankingById: Map<number, RoundRanking>
  config: TvConfig
  /** Changes on every slide change: no reshuffle animation across it. */
  viewKey: string
  reducedMotion: boolean
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>())
  const prev = useRef<{ viewKey: string; order: string[]; tops: Map<string, number> } | null>(null)
  const [badges, setBadges] = useState<Map<string, Badge>>(new Map())
  const badgeId = useRef(0)

  const rounds = roundsForView(s.rounds, view)
  const real = rows.filter((r) => r.kind !== 'dummy')
  const dummy = rows.find((r) => r.kind === 'dummy')
  const shown = real.slice(0, config.maxEntries)
  const more = real.length - shown.length
  const visibleRows = dummy ? [...shown, dummy] : shown
  const order = visibleRows.map((r) => r.key)
  const orderSig = order.join(',')
  const l = lookups(s)

  // Row height adapts to the number of rows so that the board fits 1080 px.
  const rowCount = visibleRows.length + (more > 0 ? 1 : 0)
  const rowH = Math.max(24, Math.min(58, Math.floor(700 / Math.max(rowCount, 1))))

  // --- FLIP reshuffle animation
  useLayoutEffect(() => {
    const tops = new Map<string, number>()
    for (const key of order) {
      const el = rowRefs.current.get(key)
      if (el) tops.set(key, el.offsetTop)
    }
    const before = prev.current
    prev.current = { viewKey, order, tops }
    if (!before || before.viewKey !== viewKey || before.order.join(',') === orderSig) return
    const newBadges = new Map<string, Badge>()
    order.forEach((key, index) => {
      const oldIndex = before.order.indexOf(key)
      if (oldIndex >= 0 && oldIndex !== index && key !== 'dummy') {
        newBadges.set(key, { delta: oldIndex - index, id: ++badgeId.current })
      }
      const el = rowRefs.current.get(key)
      const oldTop = before.tops.get(key)
      const newTop = tops.get(key)
      if (!reducedMotion && el && oldTop !== undefined && newTop !== undefined && oldTop !== newTop) {
        el.style.transition = 'none'
        el.style.transform = `translateY(${oldTop - newTop}px)`
        void el.offsetHeight
        el.style.transition = 'transform 0.9s cubic-bezier(.2,.8,.2,1)'
        el.style.transform = ''
      }
    })
    if (newBadges.size > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- badges derive from a DOM comparison
      setBadges((current) => new Map([...current, ...newBadges]))
    }
    // order is captured via orderSig
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderSig, viewKey, reducedMotion])

  // Badges fade after about 5 s.
  useEffect(() => {
    if (badges.size === 0) return
    const timer = window.setTimeout(() => {
      const cutoff = badgeId.current
      setBadges((current) => {
        const next = new Map([...current].filter(([, b]) => b.id > cutoff))
        return next.size === current.size ? current : next
      })
    }, 5200)
    return () => window.clearTimeout(timer)
  }, [badges])

  // --- scroll position: the target round is the rightmost visible round column.
  const roundSig = rounds.map((r) => `${r.id}:${r.status}:${rankingById.get(r.id)?.confirmedGroups ?? 0}`).join(',')
  useLayoutEffect(() => {
    const container = scrollRef.current
    if (!container) return
    let targetId = targetRoundId(rounds, rankingById, config)
    if (config.scrollMode === 'round' && config.scrollRoundId !== null && targetId === null) {
      const chosen = s.rounds.find((r) => r.id === config.scrollRoundId)
      if (chosen) {
        const earlier = rounds.filter((r) => r.roundNumber <= chosen.roundNumber)
        targetId = earlier.length ? earlier[earlier.length - 1].id : null
      }
    }
    if (targetId === null) {
      container.scrollLeft = 0
      return
    }
    const th = container.querySelector<HTMLElement>(`[data-round-head="${targetId}"]`)
    if (!th) return
    container.scrollLeft = Math.max(0, th.offsetLeft + th.offsetWidth - container.clientWidth)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey, roundSig, orderSig, config.scrollMode, config.scrollRoundId])

  return (
    <div className="tv-grid-wrap" ref={scrollRef} style={{ ['--row-h' as string]: `${rowH}px` }}>
      <table className="tv-grid">
        <thead>
          <tr className="tv-head-1">
            <th className="tv-f tv-f-rank" rowSpan={2}>
              #
            </th>
            <th className="tv-f tv-f-icon" rowSpan={2} />
            <th className="tv-f tv-f-name" rowSpan={2}>
              {view === 'best_team' ? 'Team' : 'Player'}
            </th>
            <th className="tv-f tv-f-points" rowSpan={2}>
              Points
            </th>
            {rounds.map((r) => (
              <th
                className={`tv-round-head${r.status === 'cancelled' ? ' tv-cancelled' : ''}`}
                colSpan={3}
                data-round-head={r.id}
                key={r.id}
              >
                R{r.roundNumber} {r.status === 'cancelled' ? 'Cancelled' : shortRoundName(r)}
              </th>
            ))}
          </tr>
          <tr className="tv-head-2">
            {rounds.map((r) => {
              const ranking = rankingById.get(r.id)
              return [
                <th className="tv-c-result tv-round-start" key={`${r.id}a`}>
                  {r.measurement === 'time' ? 'Time' : ranking?.millions ? 'Score (M)' : 'Score'}
                </th>,
                <th className="tv-c-rank" key={`${r.id}b`}>
                  #
                </th>,
                <th className="tv-c-points" key={`${r.id}c`}>
                  Pts
                </th>,
              ]
            })}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row, index) => {
            const isDummy = row.kind === 'dummy'
            const podium = !isDummy && row.rank !== null && row.rank <= 3 && row.total > 0 ? ` tv-place-${row.rank}` : ''
            const badge = badges.get(row.key)
            const team = row.kind !== 'player' ? l.teamById.get(row.id) : undefined
            const members =
              row.kind === 'team' ? (team?.memberIds ?? []).map((id) => l.playerById.get(id)?.name).join(' & ') : ''
            return (
              <tr
                className={`tv-row${index % 2 ? ' tv-alt' : ''}${podium}${isDummy ? ' tv-dummy' : ''}`}
                key={row.key}
                ref={(el) => {
                  if (el) rowRefs.current.set(row.key, el)
                  else rowRefs.current.delete(row.key)
                }}
              >
                <td className="tv-f tv-f-rank">
                  {isDummy ? <span className="tv-not-ranked">not ranked</span> : <span className="tv-rank">{row.rank}</span>}
                  {badge && (
                    <span className={`tv-move ${badge.delta > 0 ? 'tv-move-up' : 'tv-move-down'}`} key={badge.id}>
                      {badge.delta > 0 ? `▲${badge.delta}` : `▼${-badge.delta}`}
                    </span>
                  )}
                </td>
                <td className="tv-f tv-f-icon">
                  {team ? (
                    <span className="tv-team-icon" style={{ background: team.colorHex }}>
                      <Glyph iconKey={team.iconKey} />
                    </span>
                  ) : (
                    <Glyph iconKey={row.iconKey} />
                  )}
                </td>
                <td className="tv-f tv-f-name">
                  <span className="tv-name">
                    {row.name}
                    {row.jokersUsed > 0 && (
                      <span className="tv-jokers">{row.jokersUsed > 1 ? ` 🃏×${row.jokersUsed}` : ' 🃏'}</span>
                    )}
                  </span>
                  {members && <span className="tv-members">{members}</span>}
                </td>
                <td className="tv-f tv-f-points">{formatPoints(row.total)}</td>
                {rounds.map((r) => {
                  const cell = row.cells[r.id]
                  const ranking = rankingById.get(r.id)
                  if (!cell || r.status === 'cancelled') {
                    return [
                      <td className="tv-c-result tv-round-start" key={`${r.id}a`} />,
                      <td className="tv-c-rank" key={`${r.id}b`} />,
                      <td className="tv-c-points" key={`${r.id}c`} />,
                    ]
                  }
                  return [
                    <td className="tv-c-result tv-round-start" key={`${r.id}a`}>
                      {isDummy ? '' : formatResult(r.measurement, cell.value, cell.isFailure, ranking?.millions ?? false)}
                    </td>,
                    <td className="tv-c-rank" key={`${r.id}b`}>
                      {cell.rank ?? ''}
                    </td>,
                    <td className="tv-c-points" key={`${r.id}c`}>
                      <span className={cell.joker ? 'tv-joker-points' : undefined} title={cell.joker ? 'Joker: +50% tournament points' : undefined}>
                        {formatPoints(cell.points)}
                      </span>
                    </td>,
                  ]
                })}
              </tr>
            )
          })}
          {more > 0 && (
            <tr className="tv-more">
              <td className="tv-f tv-f-rank" />
              <td className="tv-f tv-f-icon" />
              <td className="tv-f tv-f-name">+ {more} more</td>
              <td className="tv-f tv-f-points" />
              {rounds.map((r) => (
                <td colSpan={3} key={r.id} />
              ))}
            </tr>
          )}
        </tbody>
      </table>
      {rows.length === 0 && <p className="tv-no-results">Confirmed scores will appear here.</p>}
    </div>
  )
}
