import { useMemo, useState } from 'react'
import { api } from '../../lib/api'
import { useAction, useData } from '../../app/context'
import { Card, ConfirmDialog, EmptyState, Field, Modal, TeamBadge } from '../../components/ui'
import type { PlayerInfo } from '../../shared/model'

function PlayerDialog({ player, onClose }: { player: PlayerInfo | null; onClose: () => void }) {
  const { busy, run } = useAction()
  const [name, setName] = useState(player?.name ?? '')
  async function save() {
    const trimmed = name.trim()
    if (!trimmed) return
    const ok = await run(async () => {
      if (player) await api.updatePlayer(player.id, trimmed)
      else await api.createPlayer(trimmed)
      return true
    }, player ? 'Player saved' : 'Player added')
    if (ok) {
      if (player) onClose()
      else setName('')
    }
  }
  return (
    <Modal
      footer={
        <>
          <button className="button button-secondary" onClick={onClose} type="button">
            {player ? 'Cancel' : 'Close'}
          </button>
          <button className="button button-primary" disabled={busy || !name.trim()} onClick={() => void save()} type="button">
            {player ? 'Save' : 'Add player'}
          </button>
        </>
      }
      onClose={onClose}
      title={player ? 'Edit player' : 'Add player'}
    >
      <Field hint="Max 60 characters, unique (ignoring case and extra spaces)." label="Name">
        <input
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void save()
          }}
          value={name}
        />
      </Field>
    </Modal>
  )
}

export default function PlayersTab() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<PlayerInfo | null | 'new'>(null)
  const [deleting, setDeleting] = useState<PlayerInfo | null>(null)
  const max = s.tournament?.maxJokersPerPlayer ?? 0

  const teamOf = useMemo(() => {
    const map = new Map<number, (typeof s.teams)[number]>()
    for (const team of s.teams) for (const id of team.memberIds) map.set(id, team)
    return map
  }, [s])

  const list = s.players
    .filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))

  const impact = deleting
    ? {
        team: teamOf.get(deleting.id),
        results: s.results.filter((r) => r.playerId === deleting.id).length,
        jokers: s.jokers.filter((j) => j.playerId === deleting.id).length,
      }
    : null

  return (
    <Card
      actions={
        <>
          <input
            aria-label="Search players"
            className="search-input"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search…"
            type="search"
            value={search}
          />
          <button className="button button-primary" onClick={() => setEditing('new')} type="button">
            Add player
          </button>
        </>
      }
      title={`Players (${s.players.length})`}
    >
      {list.length === 0 ? (
        <EmptyState icon="👤" title={s.players.length ? 'No player matches your search.' : 'No players yet.'} />
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Name</th>
                <th>Team</th>
                <th className="num">Jokers</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((player) => {
                const team = teamOf.get(player.id)
                const used = s.jokers.filter((j) => j.playerId === player.id).length
                return (
                  <tr key={player.id}>
                    <td>{player.name}</td>
                    <td>{team ? <TeamBadge size="sm" team={team} /> : <span className="muted">No team</span>}</td>
                    <td className="num">
                      {used}/{max}
                    </td>
                    <td>
                      <div className="admin-actions-cell">
                        <button className="button button-small button-secondary" onClick={() => setEditing(player)} type="button">
                          Edit
                        </button>
                        <button className="button button-small button-ghost" onClick={() => setDeleting(player)} type="button">
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && <PlayerDialog onClose={() => setEditing(null)} player={editing === 'new' ? null : editing} />}
      {deleting && impact && (
        <ConfirmDialog
          busy={busy}
          confirmLabel="Delete player"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            void run(async () => {
              await api.deletePlayer(deleting.id)
              setDeleting(null)
            }, 'Player deleted')
          }
          title={`Delete ${deleting.name}?`}
        >
          <ul className="problem-list">
            {impact.team ? (
              <li>
                Team <b>{impact.team.name}</b> becomes incomplete.
              </li>
            ) : (
              <li>This player is not on a team.</li>
            )}
            <li>{impact.results} result(s) will be deleted.</li>
            <li>{impact.jokers} Joker(s) will be deleted.</li>
          </ul>
        </ConfirmDialog>
      )}
    </Card>
  )
}
