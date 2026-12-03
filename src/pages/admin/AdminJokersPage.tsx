import { useState } from 'react'
import { api } from '../../lib/api'
import { useAction, useData } from '../../app/context'
import { Card, ConfirmDialog, EmptyState, Modal, Pill, Tabs, TeamBadge } from '../../components/ui'
import { jokerBlockReason, sortedRounds, teammateOf, type JokerBlockReason } from '../../shared/compute'
import type { PlayerInfo, StateSnapshot } from '../../shared/model'
import { AdminPage, StatTile } from './AdminCommon'

const REASON_TEXT: Record<JokerBlockReason, string> = {
  cancelled: 'cancelled',
  not_allowed: 'Jokers not allowed',
  started: '',
  need_team: 'needs a complete team',
}

function AllocateDialog({ player, onClose }: { player: PlayerInfo; onClose: () => void }) {
  const { s } = useData()
  const { busy, run } = useAction()
  const max = s.tournament?.maxJokersPerPlayer ?? 0
  const current = new Set(s.jokers.filter((j) => j.playerId === player.id).map((j) => j.roundId))
  const [selected, setSelected] = useState<Set<number>>(() => new Set(current))
  const rounds = sortedRounds(s.rounds)
  const mate = teammateOf(s, player.id)
  const tooMany = selected.size > max

  async function save() {
    const ok = await run(async () => {
      await api.setPlayerJokers(player.id, [...selected])
      return true
    }, `Jokers saved for ${player.name}`)
    if (ok) onClose()
  }

  return (
    <Modal
      footer={
        <>
          <button className="button button-secondary" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="button button-primary" disabled={busy || tooMany} onClick={() => void save()} type="button">
            Save Jokers
          </button>
        </>
      }
      onClose={onClose}
      title={`Allocate Jokers — ${player.name}`}
    >
      <p className="small muted">
        {selected.size} of {max} selected. As admin you can allocate at any time, also when allocation is closed. A Duo Joker also counts for the
        teammate{mate ? ` (${mate.name})` : ''}.
      </p>
      {rounds.length === 0 && <p className="muted">No rounds yet.</p>}
      <div>
        {rounds.map((round) => {
          const has = current.has(round.id)
          const reason = jokerBlockReason(s, player.id, round)
          const reasonText = reason === 'started' ? (has ? 'locked — round started' : 'already played') : reason ? REASON_TEXT[reason] : ''
          const disabled = reason !== null
          return (
            <label className="round-check" key={round.id}>
              <input
                checked={selected.has(round.id)}
                disabled={disabled}
                onChange={(event) => {
                  const next = new Set(selected)
                  if (event.target.checked) next.add(round.id)
                  else next.delete(round.id)
                  setSelected(next)
                }}
                type="checkbox"
              />
              <span>
                <b>R{round.roundNumber}</b> {round.gameTypeName}
                {round.playType === 'duo' && <span className="muted"> (Duo{mate ? `, with ${mate.name}` : ''})</span>}
              </span>
              {reasonText && <span className="reason">{reasonText}</span>}
            </label>
          )
        })}
      </div>
      {tooMany && (
        <p className="form-error" role="alert">
          Too many rounds selected (maximum {max}).
        </p>
      )}
    </Modal>
  )
}

function jokerChips(s: StateSnapshot, playerId: number) {
  const mate = teammateOf(s, playerId)
  return sortedRounds(s.rounds.filter((r) => s.jokers.some((j) => j.playerId === playerId && j.roundId === r.id))).map((round) => (
    <span className={`chip${round.status === 'cancelled' ? ' chip-cancelled' : ''}`} key={round.id}>
      🃏 R{round.roundNumber} {round.gameTypeName}
      {round.playType === 'duo' ? ` (Duo${mate ? `, with ${mate.name}` : ''})` : ''}
    </span>
  ))
}

type Filter = 'all' | 'unallocated' | 'allocated'

export default function AdminJokersPage() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [filter, setFilter] = useState<Filter>('all')
  const [allocating, setAllocating] = useState<PlayerInfo | null>(null)
  const [toggling, setToggling] = useState(false)
  const t = s.tournament
  const usedBy = (id: number) => s.jokers.filter((j) => j.playerId === id).length
  const highest = Math.max(0, ...s.players.map((p) => usedBy(p.id)))
  const [maxDraft, setMaxDraft] = useState<number | null>(null)

  if (!t) {
    return (
      <AdminPage title="Jokers">
        <EmptyState icon="🃏" title="There is no tournament yet." />
      </AdminPage>
    )
  }
  const max = t.maxJokersPerPlayer
  const maxValue = maxDraft ?? max
  const withUnallocated = s.players.filter((p) => usedBy(p.id) < max)
  const players = [...s.players]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((p) => (filter === 'all' ? true : filter === 'unallocated' ? usedBy(p.id) < max : usedBy(p.id) > 0))

  const teamOf = (playerId: number) => s.teams.find((team) => team.memberIds.includes(playerId))
  const name = (id: number) => s.players.find((p) => p.id === id)?.name ?? ''

  return (
    <AdminPage title="Jokers">
      <Card title="Allocation">
        <div className="row-between">
          <div className="row">
            <Pill tone={t.jokerAllocationOpen ? 'good' : 'muted'}>Allocation {t.jokerAllocationOpen ? 'open' : 'closed'}</Pill>
            <span className="small muted">It never closes automatically.</span>
          </div>
          <button className="button button-secondary" onClick={() => setToggling(true)} type="button">
            {t.jokerAllocationOpen ? 'Close allocation' : 'Open allocation'}
          </button>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <label className="row">
            <span className="field-label">Maximum Jokers per player</span>
            <select onChange={(event) => setMaxDraft(Number(event.target.value))} style={{ width: 90 }} value={maxValue}>
              {Array.from({ length: 11 }, (_, n) => (
                <option disabled={n < highest} key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button
            className="button button-primary"
            disabled={busy || maxValue === max}
            onClick={() =>
              void run(async () => {
                await api.setJokerSettings({ maxJokersPerPlayer: maxValue })
                setMaxDraft(null)
              }, 'Maximum saved')
            }
            type="button"
          >
            Save maximum
          </button>
          {highest > 0 && <span className="small muted">Can't be lower than {highest} (already allocated by a player).</span>}
        </div>
      </Card>

      <div className="grid-tiles">
        <StatTile label="Jokers allocated" value={`${s.jokers.length}/${s.players.length * max}`} />
        <StatTile label="Players with unallocated Jokers" value={withUnallocated.length} />
      </div>

      <Card title="Players">
        <Tabs
          label="Filter players"
          onChange={setFilter}
          tabs={[
            { value: 'all', label: 'All' },
            { value: 'unallocated', label: 'With unallocated' },
            { value: 'allocated', label: 'With allocated' },
          ]}
          value={filter}
        />
        {players.length === 0 ? (
          <EmptyState icon="🃏" title="No players match this filter." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Team</th>
                  <th>Used</th>
                  <th>Allocated rounds</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {players.map((p) => {
                  const used = usedBy(p.id)
                  return (
                    <tr key={p.id}>
                      <td>{p.name}</td>
                      <td>{teamOf(p.id) ? <TeamBadge size="sm" team={teamOf(p.id)} /> : <span className="muted">No team</span>}</td>
                      <td className="nowrap">
                        {used} of {max}
                        {max > 0 && used >= max ? ' — all used' : ''}
                      </td>
                      <td>{jokerChips(s, p.id)}</td>
                      <td>
                        <button className="button button-small button-secondary" onClick={() => setAllocating(p)} type="button">
                          Allocate…
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Jokers per round">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Round</th>
                <th>Play type</th>
                <th className="num">Count</th>
                <th>Allocated by</th>
              </tr>
            </thead>
            <tbody>
              {sortedRounds(s.rounds).map((round) => {
                const rows = s.jokers.filter((j) => j.roundId === round.id)
                let by: string
                if (round.playType === 'duo') {
                  const teamIds = [...new Set(rows.map((j) => j.teamId).filter((id): id is number => id !== null))]
                  by = teamIds
                    .map((teamId) => {
                      const team = s.teams.find((tm) => tm.id === teamId)
                      const names = rows.filter((j) => j.teamId === teamId).map((j) => name(j.playerId))
                      return `${names.join(' & ')}${team ? ` (${team.name})` : ''}`
                    })
                    .join(', ')
                } else {
                  by = rows.map((j) => name(j.playerId)).join(', ')
                }
                return (
                  <tr className={round.status === 'cancelled' ? 'row-dimmed' : undefined} key={round.id}>
                    <td>
                      R{round.roundNumber} {round.gameTypeName}
                    </td>
                    <td>{round.playType === 'duo' ? 'Duo' : 'Single-play'}</td>
                    <td className="num">{rows.length}</td>
                    <td>{by || <span className="muted">—</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {allocating && <AllocateDialog onClose={() => setAllocating(null)} player={allocating} />}
      {toggling && (
        <ConfirmDialog
          busy={busy}
          confirmLabel={t.jokerAllocationOpen ? 'Close allocation' : 'Open allocation'}
          onCancel={() => setToggling(false)}
          onConfirm={() =>
            void run(async () => {
              await api.setJokerSettings({ jokerAllocationOpen: !t.jokerAllocationOpen })
              setToggling(false)
            }, t.jokerAllocationOpen ? 'Joker allocation closed' : 'Joker allocation opened')
          }
          title={t.jokerAllocationOpen ? 'Close Joker allocation?' : 'Open Joker allocation?'}
        >
          <p>
            {t.jokerAllocationOpen
              ? 'Players can still view their Jokers but no longer change them. As admin you can still allocate.'
              : 'Players can allocate their Jokers on rounds they have not played yet.'}
          </p>
        </ConfirmDialog>
      )}
    </AdminPage>
  )
}
