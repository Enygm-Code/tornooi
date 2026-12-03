// Admin → Reports (13.5): read-only, live, current tournament only, no export.
import { useMemo, useState, type ReactNode } from 'react'
import { useData } from '../../app/context'
import { Card, EmptyState, JokerMark, Pill, Points, ProgressBar, RankCell, StatusPill, Tabs, TeamBadge } from '../../components/ui'
import {
  lookups,
  playerGroupId,
  playerTeam,
  sortedGroups,
  sortedRounds,
  tournamentProgress,
  type RoundEntry,
  type RoundRanking,
  type StandingRow,
} from '../../shared/compute'
import { formatPoints, formatResult, medal } from '../../shared/format'
import type { RoundInfo, StateSnapshot } from '../../shared/model'
import '../../styles/reports.css'

type ReportTab = 'overview' | 'player' | 'team' | 'rounds' | 'jokers' | 'full'

const TABS: readonly { value: ReportTab; label: string }[] = [
  { value: 'overview', label: 'Tournament overview' },
  { value: 'player', label: 'Player report' },
  { value: 'team', label: 'Team report' },
  { value: 'rounds', label: 'Round-by-round' },
  { value: 'jokers', label: 'Joker usage' },
  { value: 'full', label: 'Full results' },
]

export default function ReportsPage() {
  const { s, loaded } = useData()
  const [tab, setTab] = useState<ReportTab>('overview')
  if (loaded && !s.tournament) {
    return (
      <div className="stack">
        <h1>Reports</h1>
        <EmptyState title="No tournament yet">Create a tournament on the Dashboard first.</EmptyState>
      </div>
    )
  }
  return (
    <div className="stack reports">
      <h1>Reports</h1>
      <Tabs label="Reports" onChange={setTab} tabs={TABS} value={tab} />
      {tab === 'overview' && <OverviewReport />}
      {tab === 'player' && <PlayerReport />}
      {tab === 'team' && <TeamReport />}
      {tab === 'rounds' && <RoundByRoundReport />}
      {tab === 'jokers' && <JokerReport />}
      {tab === 'full' && <FullResults />}
    </div>
  )
}

// ------------------------------------------------------------------ helpers

function roundProgressPill(round: RoundInfo, ranking: RoundRanking | undefined) {
  if (round.status === 'cancelled' || !ranking) return <Pill tone="bad">Cancelled</Pill>
  if (ranking.allConfirmed) return <Pill tone="good">Complete</Pill>
  if (ranking.confirmedGroups === 0 && ranking.inProgressGroups === 0) return <Pill tone="muted">Not started</Pill>
  return (
    <Pill tone="warn">
      Provisional ({ranking.confirmedGroups}/{ranking.activeGroups})
    </Pill>
  )
}

function entryResult(round: RoundInfo, ranking: RoundRanking, entry: RoundEntry): string {
  return formatResult(round.measurement, entry.value, entry.isFailure, ranking.millions)
}

function entryName(s: StateSnapshot, entry: RoundEntry): string {
  const l = lookups(s)
  if (entry.kind === 'team') return l.teamById.get(entry.id)?.name ?? '—'
  return l.playerById.get(entry.id)?.name ?? '—'
}

function groupName(s: StateSnapshot, groupId: number | null): string {
  if (groupId === null) return '—'
  return s.groups.find((g) => g.id === groupId)?.name ?? '—'
}

function rankBox(label: string, row: StandingRow | undefined) {
  return (
    <div className="stat-tile">
      <span className="stat-label">{label}</span>
      <span className="stat-value">
        {row && row.rank !== null ? `#${row.rank} · ${formatPoints(row.total)}` : '—'}
      </span>
      <span className="stat-sub">
        🃏 {row?.jokersUsed ?? 0} Joker round{row?.jokersUsed === 1 ? '' : 's'}
      </span>
    </div>
  )
}

function NameFilter({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      aria-label={placeholder}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      type="search"
      value={value}
    />
  )
}

// ------------------------------------------------------------------ 1. overview

function LeaderTile({ title, rows }: { title: string; rows: StandingRow[] }) {
  const ranked = rows.filter((r) => r.kind !== 'dummy' && r.rank !== null && r.total > 0)
  const leaders = ranked.filter((r) => r.rank === 1)
  const podium = ranked.filter((r) => (r.rank ?? 99) <= 3)
  return (
    <div className="stat-tile leader-tile">
      <span className="stat-label">{title}</span>
      {podium.length === 0 ? (
        <span className="muted">No points yet</span>
      ) : (
        <>
          {leaders.length > 1 && <Pill tone="accent">Co-leaders (tie)</Pill>}
          <ul className="leader-list">
            {podium.map((row) => (
              <li key={row.key}>
                <span>{medal(row.rank)}</span> <b>{row.name}</b> <span className="muted">{formatPoints(row.total)} pts</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function OverviewReport() {
  const { s, c } = useData()
  const realTeams = s.teams.filter((t) => !t.isDummy)
  const hasDummy = s.teams.some((t) => t.isDummy)
  const cancelled = s.rounds.filter((r) => r.status === 'cancelled').length
  const progress = tournamentProgress(s)
  const groups = sortedGroups(s.groups)
  const max = s.tournament?.maxJokersPerPlayer ?? 0
  return (
    <div className="stack">
      <div className="grid-tiles">
        <div className="stat-tile">
          <span className="stat-label">Status</span>
          <span className="stat-value">{s.tournament?.status === 'published' ? 'Published' : 'Draft'}</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Players</span>
          <span className="stat-value">{s.players.length}</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Teams</span>
          <span className="stat-value">{realTeams.length}</span>
          {hasDummy && <span className="stat-sub">+ The Dummies</span>}
        </div>
        <div className="stat-tile">
          <span className="stat-label">Groups</span>
          <span className="stat-value">{s.groups.length}</span>
        </div>
        <div className="stat-tile">
          <span className="stat-label">Rounds</span>
          <span className="stat-value">{s.rounds.length - cancelled}</span>
          {cancelled > 0 && <span className="stat-sub">+ {cancelled} cancelled</span>}
        </div>
        <div className="stat-tile">
          <span className="stat-label">Groups confirmed</span>
          <span className="stat-value">
            {progress.confirmed} / {progress.total}
          </span>
          <ProgressBar label="Groups confirmed" max={progress.total} value={progress.confirmed} />
        </div>
        <div className="stat-tile">
          <span className="stat-label">Jokers allocated</span>
          <span className="stat-value">
            {s.jokers.length} / {s.players.length * max}
          </span>
        </div>
      </div>
      <div className="grid-3">
        <LeaderTile rows={s.standings.allround} title="Allround" />
        <LeaderTile rows={s.standings.bestSingle} title="Best Single" />
        <LeaderTile rows={s.standings.bestTeam} title="Best Team" />
      </div>
      <Card title="Rounds">
        {s.rounds.length === 0 ? (
          <EmptyState title="No rounds yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Game Type</th>
                  <th>Table</th>
                  <th>Progress</th>
                  {groups.map((g) => (
                    <th key={g.id}>{g.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedRounds(s.rounds).map((round) => (
                  <tr className={round.status === 'cancelled' ? 'dimmed' : undefined} key={round.id}>
                    <td>{round.roundNumber}</td>
                    <td>{round.gameTypeName}</td>
                    <td>{round.tableName}</td>
                    <td>{roundProgressPill(round, c.rankingById.get(round.id))}</td>
                    {groups.map((g) => {
                      const rg = lookups(s).roundGroup(round.id, g.id)
                      return <td key={g.id}>{rg ? <StatusPill status={rg.status} /> : '—'}</td>
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------ 2. player

function groupStatusLabel(s: StateSnapshot, round: RoundInfo, groupId: number | null) {
  if (round.status === 'cancelled') return <Pill tone="bad">Round cancelled</Pill>
  if (groupId === null) return <span className="muted">—</span>
  const rg = lookups(s).roundGroup(round.id, groupId)
  return rg ? <StatusPill status={rg.status} /> : <span className="muted">—</span>
}

function PlayerReport() {
  const { s, c } = useData()
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const players = useMemo(
    () => [...s.players].sort((a, b) => a.name.localeCompare(b.name)),
    [s.players],
  )
  const visible = players.filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase()))
  const playerId = selected !== null && players.some((p) => p.id === selected) ? selected : visible[0]?.id ?? null
  const player = players.find((p) => p.id === playerId)
  const team = player ? playerTeam(s, player.id) : undefined
  const groupId = player ? playerGroupId(s, player.id) : null
  const jokersUsed = player ? s.jokers.filter((j) => j.playerId === player.id).length : 0
  const max = s.tournament?.maxJokersPerPlayer ?? 0
  return (
    <div className="stack">
      <div className="report-filters">
        <NameFilter onChange={setFilter} placeholder="Filter by name" value={filter} />
        <select aria-label="Player" onChange={(e) => setSelected(Number(e.target.value))} value={playerId ?? ''}>
          {visible.length === 0 && <option value="">No players</option>}
          {visible.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {!player ? (
        <EmptyState title="No player selected" />
      ) : (
        <>
          <Card>
            <div className="row-between">
              <div>
                <h2>{player.name}</h2>
                <p className="muted">
                  {team ? <TeamBadge size="sm" team={team} /> : 'No team'} · Group {groupName(s, groupId)}
                </p>
              </div>
              <Pill tone="accent">
                🃏 Jokers {jokersUsed}/{max}
              </Pill>
            </div>
          </Card>
          <div className="grid-3">
            {rankBox('Allround', s.standings.allround.find((r) => r.kind === 'player' && r.id === player.id))}
            {rankBox('Best Single', s.standings.bestSingle.find((r) => r.id === player.id))}
            {rankBox('Best Team', team ? s.standings.bestTeam.find((r) => r.kind === 'team' && r.id === team.id) : undefined)}
          </div>
          <Card title="Rounds">
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Round</th>
                    <th>Game Type</th>
                    <th>Type</th>
                    <th>For</th>
                    <th>Result</th>
                    <th>Rank</th>
                    <th className="num">Points</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRounds(s.rounds).map((round) => {
                    const ranking = c.rankingById.get(round.id)
                    const entry = ranking?.entries.find((e) =>
                      round.playType === 'duo' ? e.kind === 'team' && e.id === team?.id : e.kind === 'player' && e.id === player.id,
                    )
                    return (
                      <tr className={round.status === 'cancelled' ? 'dimmed' : undefined} key={round.id}>
                        <td>R{round.roundNumber}</td>
                        <td>{round.gameTypeName}</td>
                        <td>{round.playType === 'duo' ? 'Duo' : 'Single'}</td>
                        <td>{round.playType === 'duo' ? team?.name ?? '—' : 'Self'}</td>
                        <td>{entry && ranking ? entryResult(round, ranking, entry) : '—'}</td>
                        <td>
                          <RankCell rank={entry?.rank} />
                        </td>
                        <td className="num">
                          {entry?.counted ? <Points joker={entry.joker} value={entry.points} /> : '—'}
                        </td>
                        <td>{groupStatusLabel(s, round, entry?.groupId ?? groupId)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ 3. team

function TeamReport() {
  const { s, c } = useData()
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const l = lookups(s)
  const teams = useMemo(
    () => s.teams.filter((t) => !t.isDummy).sort((a, b) => a.name.localeCompare(b.name)),
    [s.teams],
  )
  const q = filter.trim().toLowerCase()
  const visible = teams.filter(
    (t) =>
      t.name.toLowerCase().includes(q) ||
      t.memberIds.some((id) => l.playerById.get(id)?.name.toLowerCase().includes(q)),
  )
  const teamId = selected !== null && teams.some((t) => t.id === selected) ? selected : visible[0]?.id ?? null
  const team = teams.find((t) => t.id === teamId)
  const members = (team?.memberIds ?? []).map((id) => l.playerById.get(id)).filter((p) => !!p)
  const groupId = team ? l.groupByTeam.get(team.id) ?? null : null
  const rounds = sortedRounds(s.rounds)
  return (
    <div className="stack">
      <div className="report-filters">
        <NameFilter onChange={setFilter} placeholder="Filter by team or player" value={filter} />
        <select aria-label="Team" onChange={(e) => setSelected(Number(e.target.value))} value={teamId ?? ''}>
          {visible.length === 0 && <option value="">No teams</option>}
          {visible.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      {!team ? (
        <EmptyState title="No team selected" />
      ) : (
        <>
          <Card>
            <div className="row">
              <TeamBadge size="lg" team={team} />
              <span className="muted">
                {members.map((m) => m.name).join(' & ') || 'No members'} · Group {groupName(s, groupId)}
              </span>
            </div>
          </Card>
          <div className="grid-3">
            {rankBox('Best Team', s.standings.bestTeam.find((r) => r.kind === 'team' && r.id === team.id))}
            {members.map((m) => (
              <div key={m.id}>{rankBox(`${m.name} · Allround`, s.standings.allround.find((r) => r.kind === 'player' && r.id === m.id))}</div>
            ))}
          </div>
          <Card title="Duo rounds (team result)">
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Round</th>
                    <th>Game Type</th>
                    <th>Result</th>
                    <th>Rank</th>
                    <th className="num">Points</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rounds.filter((r) => r.playType === 'duo').map((round) => {
                    const ranking = c.rankingById.get(round.id)
                    const entry = ranking?.entries.find((e) => e.kind === 'team' && e.id === team.id)
                    return (
                      <tr className={round.status === 'cancelled' ? 'dimmed' : undefined} key={round.id}>
                        <td>R{round.roundNumber}</td>
                        <td>{round.gameTypeName}</td>
                        <td>{entry && ranking ? entryResult(round, ranking, entry) : '—'}</td>
                        <td>
                          <RankCell rank={entry?.rank} />
                        </td>
                        <td className="num">{entry?.counted ? <Points joker={entry.joker} value={entry.points} /> : '—'}</td>
                        <td>{groupStatusLabel(s, round, entry?.groupId ?? groupId)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Single-play rounds (members)">
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Round</th>
                    <th>Game Type</th>
                    {members.map((m) => (
                      <th key={m.id}>{m.name}</th>
                    ))}
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rounds.filter((r) => r.playType === 'single').map((round) => {
                    const ranking = c.rankingById.get(round.id)
                    return (
                      <tr className={round.status === 'cancelled' ? 'dimmed' : undefined} key={round.id}>
                        <td>R{round.roundNumber}</td>
                        <td>{round.gameTypeName}</td>
                        {members.map((m) => {
                          const entry = ranking?.entries.find((e) => e.kind === 'player' && e.id === m.id)
                          return (
                            <td key={m.id}>
                              {entry && ranking ? (
                                <span className="row">
                                  {entryResult(round, ranking, entry)} <RankCell rank={entry.rank} />
                                  {entry.counted && <Points joker={entry.joker} value={entry.points} />}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                          )
                        })}
                        <td>{groupStatusLabel(s, round, groupId)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ 4. round-by-round

function RoundByRoundReport() {
  const { s, c } = useData()
  const [roundFilter, setRoundFilter] = useState<number | 'all'>('all')
  const [nameFilter, setNameFilter] = useState('')
  const [includeCancelled, setIncludeCancelled] = useState(false)
  const l = lookups(s)
  const rounds = sortedRounds(s.rounds).filter(
    (r) => (includeCancelled || r.status !== 'cancelled') && (roundFilter === 'all' || r.id === roundFilter),
  )
  const q = nameFilter.trim().toLowerCase()
  const matches = (entry: RoundEntry) => {
    if (!q) return true
    const names = [entryName(s, entry), ...entry.playerIds.map((id) => l.playerById.get(id)?.name ?? '')]
    return names.some((n) => n.toLowerCase().includes(q))
  }
  return (
    <div className="stack">
      <div className="report-filters">
        <select
          aria-label="Round"
          onChange={(e) => setRoundFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          value={roundFilter}
        >
          <option value="all">All rounds</option>
          {sortedRounds(s.rounds).map((r) => (
            <option key={r.id} value={r.id}>
              Round {r.roundNumber}: {r.gameTypeName}
            </option>
          ))}
        </select>
        <NameFilter onChange={setNameFilter} placeholder="Filter by name" value={nameFilter} />
        <label className="check">
          <input checked={includeCancelled} onChange={(e) => setIncludeCancelled(e.target.checked)} type="checkbox" />
          Include cancelled rounds
        </label>
      </div>
      {rounds.length === 0 && <EmptyState title="No rounds to show" />}
      {rounds.map((round) => {
        const ranking = c.rankingById.get(round.id)
        if (!ranking) return null
        const n = ranking.n
        const entries = ranking.entries.filter(matches)
        const dummyName = l.dummyTeam?.name ?? 'The Dummies'
        const showDummies = !q || dummyName.toLowerCase().includes(q)
        return (
          <Card
            actions={roundProgressPill(round, ranking)}
            className={round.status === 'cancelled' ? 'dimmed-card' : undefined}
            key={round.id}
            title={`Round ${round.roundNumber}: ${round.gameTypeName} · ${round.tableName}`}
          >
            <p className="muted small round-formula">
              N = {n} real players ·{' '}
              {round.playType === 'duo' ? `Duo points ${n}, ${n - 2}…` : `Single-play ${n}, ${n - 1}…`} · provisional until
              all groups are confirmed
            </p>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>{round.playType === 'duo' ? 'Team' : 'Player'}</th>
                    <th>Group</th>
                    <th>Result</th>
                    <th className="num">Base</th>
                    <th className="num">Points</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={`${entry.kind}${entry.id}`}>
                      <td>
                        <RankCell rank={entry.rank} />
                      </td>
                      <td>
                        {entry.kind === 'team' ? (
                          <span className="stack-sm">
                            <TeamBadge size="sm" team={l.teamById.get(entry.id)} />
                            <span className="muted small">
                              {entry.playerIds.map((id) => l.playerById.get(id)?.name).join(' & ')}
                            </span>
                          </span>
                        ) : (
                          entryName(s, entry)
                        )}
                      </td>
                      <td>{groupName(s, entry.groupId)}</td>
                      <td>{entryResult(round, ranking, entry)}</td>
                      <td className="num">{entry.basePoints === null ? '—' : formatPoints(entry.basePoints)}</td>
                      <td className="num">{entry.counted ? <Points joker={entry.joker} value={entry.points} /> : '—'}</td>
                      <td className="small">
                        {ranking.cancelled
                          ? 'Round cancelled'
                          : !entry.counted
                            ? lookups(s).roundGroup(round.id, entry.groupId)?.status === 'cancelled'
                              ? 'Group cancelled'
                              : 'Not confirmed yet'
                            : entry.joker
                              ? '🃏 Joker ×1.5'
                              : ''}
                      </td>
                    </tr>
                  ))}
                  {showDummies &&
                    ranking.dummies.map((d) => (
                      <tr className="dummy-row" key={`dummy${d.groupId}`}>
                        <td>—</td>
                        <td>{dummyName}</td>
                        <td>{groupName(s, d.groupId)}</td>
                        <td>—</td>
                        <td className="num">—</td>
                        <td className="num">{d.counted ? formatPoints(d.points) : '—'}</td>
                        <td className="small">
                          {d.counted ? 'Fixed points, not ranked' : ranking.cancelled ? 'Round cancelled' : 'Not confirmed yet'}
                        </td>
                      </tr>
                    ))}
                  {entries.length === 0 && (!showDummies || ranking.dummies.length === 0) && (
                    <tr>
                      <td className="muted" colSpan={7}>
                        No results yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------------ 5. jokers

function JokerReport() {
  const { s, c } = useData()
  const l = lookups(s)
  const max = s.tournament?.maxJokersPerPlayer ?? 0
  const roundById = new Map(s.rounds.map((r) => [r.id, r]))
  const players = [...s.players].sort((a, b) => a.name.localeCompare(b.name))
  const totalAllowed = players.length * max
  const withUnallocated = players.filter((p) => s.jokers.filter((j) => j.playerId === p.id).length < max).length
  return (
    <div className="stack">
      <p className="muted">
        {s.jokers.length} of {totalAllowed} Jokers allocated · {withUnallocated} player{withUnallocated === 1 ? '' : 's'}{' '}
        with unallocated Jokers · allocation {s.tournament?.jokerAllocationOpen ? 'open' : 'closed'}
      </p>
      <Card>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Player</th>
                <th>Team</th>
                <th className="num">Jokers (max)</th>
                <th className="num">Unallocated</th>
                <th>Allocated rounds</th>
                <th className="num">Bonus points</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => {
                const jokers = s.jokers
                  .filter((j) => j.playerId === p.id)
                  .sort((a, b) => (roundById.get(a.roundId)?.roundNumber ?? 0) - (roundById.get(b.roundId)?.roundNumber ?? 0))
                let bonus = 0
                const chips = jokers.map((j) => {
                  const round = roundById.get(j.roundId)
                  const ranking = c.rankingById.get(j.roundId)
                  const team = l.teamByPlayer.get(p.id)
                  const entry = ranking?.entries.find((e) =>
                    round?.playType === 'duo' ? e.kind === 'team' && e.id === team?.id : e.kind === 'player' && e.id === p.id,
                  )
                  let status: ReactNode
                  if (!round || round.status === 'cancelled') status = <Pill tone="bad">cancelled</Pill>
                  else if (entry?.counted && entry.points !== null && entry.basePoints !== null) {
                    const b = entry.points - entry.basePoints
                    bonus += b
                    status = <Pill tone="good">+{formatPoints(b)}</Pill>
                  } else status = <Pill tone="muted">pending</Pill>
                  return (
                    <span className="joker-chip" key={j.roundId}>
                      🃏 R{round?.roundNumber ?? '?'} {round?.gameTypeName ?? ''}
                      {round?.playType === 'duo' ? ' (Duo)' : ''} {status}
                    </span>
                  )
                })
                const team = l.teamByPlayer.get(p.id)
                return (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>{team ? <TeamBadge size="sm" team={team} /> : <span className="muted">No team</span>}</td>
                    <td className="num">
                      {jokers.length} ({max})
                    </td>
                    <td className="num">{Math.max(0, max - jokers.length)}</td>
                    <td>
                      <div className="chip-row">{chips.length ? chips : <span className="muted">—</span>}</div>
                    </td>
                    <td className="num">{bonus > 0 ? <Points joker value={bonus} /> : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

// ------------------------------------------------------------------ 6. full results

function StandingsTable({ title, rows, kind }: { title: string; rows: StandingRow[]; kind: 'single' | 'duo' | 'all' }) {
  const { s } = useData()
  const rounds = sortedRounds(s.rounds).filter((r) => kind === 'all' || r.playType === kind)
  const l = lookups(s)
  return (
    <Card title={title}>
      {rows.length === 0 ? (
        <EmptyState title="Nothing to show yet" />
      ) : (
        <div className="table-wrap">
          <table className="data full-results">
            <thead>
              <tr>
                <th className="sticky-col">#</th>
                <th>{kind === 'duo' ? 'Team' : 'Player'}</th>
                <th className="num">Points</th>
                <th className="num">🃏</th>
                {rounds.map((r) => (
                  <th className={`num${r.status === 'cancelled' ? ' text-bad' : ''}`} key={r.id} title={r.gameTypeName}>
                    R{r.roundNumber}
                    {r.status === 'cancelled' ? ' ✕' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr className={row.kind === 'dummy' ? 'dummy-row' : undefined} key={row.key}>
                  <td className="sticky-col">{row.kind === 'dummy' ? '—' : <RankCell rank={row.rank} />}</td>
                  <td>
                    {row.kind === 'player' ? (
                      row.name
                    ) : (
                      <span className="stack-sm">
                        <TeamBadge size="sm" team={l.teamById.get(row.id)} />
                        {row.kind === 'dummy' ? (
                          <span className="small">(not ranked, no prizes)</span>
                        ) : (
                          <span className="muted small">
                            {(l.teamById.get(row.id)?.memberIds ?? []).map((id) => l.playerById.get(id)?.name).join(' & ')}
                          </span>
                        )}
                      </span>
                    )}
                  </td>
                  <td className="num">
                    <b>{formatPoints(row.total)}</b>
                  </td>
                  <td className="num">{row.jokersUsed || ''}</td>
                  {rounds.map((r) => {
                    const cell = row.cells[r.id]
                    return (
                      <td className="num" key={r.id}>
                        {cell ? <Points joker={cell.joker} value={cell.points} /> : <span className="muted">—</span>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function FullResults() {
  const { s } = useData()
  return (
    <div className="stack">
      <p className="muted">
        Ties share a rank (co-winners). Circled points include a Joker. Cancelled rounds contribute nothing.{' '}
        <JokerMark /> = Jokers used.
      </p>
      <StandingsTable kind="all" rows={s.standings.allround} title="Allround" />
      <StandingsTable kind="single" rows={s.standings.bestSingle} title="Best Single" />
      <StandingsTable kind="duo" rows={s.standings.bestTeam} title="Best Team" />
    </div>
  )
}
