import { useState } from 'react'
import { api } from '../../lib/api'
import { useAction, useData } from '../../app/context'
import { Card, ConfirmDialog, EmptyState, Field, IconPicker, Modal, Pill, TeamBadge } from '../../components/ui'
import { ICON_BY_KEY } from '../../shared/iconCatalog'
import type { TeamInfo } from '../../shared/model'

export const SWATCHES = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#0ea5e9',
  '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#64748b',
]
const ROUND_ROBIN_ICONS = [
  'pinball', 'trophy', 'star', 'crown', 'jackpot', 'target', 'multiball', 'rocket', 'fire', 'lightning',
  'alien', 'robot', 'ufo', 'dice', 'joystick', 'bumper', 'magnet', 'bell', 'spinner', 'flag',
].filter((key) => key in ICON_BY_KEY)

interface Draft {
  name: string
  colorHex: string
  iconKey: string
  player1Id: number | null
  player2Id: number | null
}

function TeamDialog({ team, onClose }: { team: TeamInfo | null; onClose: () => void }) {
  const { s } = useData()
  const { busy, run } = useAction()
  const realCount = s.teams.filter((t) => !t.isDummy).length
  const [draft, setDraft] = useState<Draft>(() =>
    team
      ? {
          name: team.name,
          colorHex: team.colorHex,
          iconKey: team.iconKey,
          player1Id: team.memberIds[0] ?? null,
          player2Id: team.memberIds[1] ?? null,
        }
      : {
          name: '',
          colorHex: SWATCHES[realCount % SWATCHES.length],
          iconKey: ROUND_ROBIN_ICONS[realCount % ROUND_ROBIN_ICONS.length] ?? 'pinball',
          player1Id: null,
          player2Id: null,
        },
  )
  const [picking, setPicking] = useState(false)
  const taken = new Set(s.teams.filter((t) => t.id !== team?.id).flatMap((t) => t.memberIds))
  const available = s.players.filter((p) => !taken.has(p.id)).sort((a, b) => a.name.localeCompare(b.name))
  const validColor = /^#[0-9a-fA-F]{6}$/.test(draft.colorHex)

  async function save() {
    if (draft.player1Id !== null && draft.player1Id === draft.player2Id) return
    const input = { ...draft, name: draft.name.trim(), colorHex: draft.colorHex.toLowerCase() }
    const ok = await run(async () => {
      if (team) await api.updateTeam(team.id, input)
      else await api.createTeam(input)
      return true
    }, team ? 'Team saved' : 'Team added')
    if (ok) onClose()
  }

  const slot = (which: 'player1Id' | 'player2Id', label: string) => {
    const other = which === 'player1Id' ? draft.player2Id : draft.player1Id
    return (
      <Field label={label}>
        <select
          onChange={(event) => setDraft({ ...draft, [which]: event.target.value ? Number(event.target.value) : null })}
          value={draft[which] ?? ''}
        >
          <option value="">Empty slot</option>
          {available
            .filter((p) => p.id !== other)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </Field>
    )
  }

  return (
    <Modal
      footer={
        <>
          <button className="button button-secondary" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="button button-primary" disabled={busy || !validColor} onClick={() => void save()} type="button">
            {team ? 'Save team' : 'Add team'}
          </button>
        </>
      }
      onClose={onClose}
      title={team ? 'Edit team' : 'Add team'}
      wide
    >
      <div className="form-grid">
        <Field hint='Leave blank for "Team N".' label="Team name">
          <input maxLength={80} onChange={(event) => setDraft({ ...draft, name: event.target.value })} value={draft.name} />
        </Field>
        {slot('player1Id', 'Player 1')}
        {slot('player2Id', 'Player 2')}
      </div>
      <div className="field">
        <span className="field-label">Colour</span>
        <div className="row">
          <input
            aria-label="Team colour"
            onChange={(event) => setDraft({ ...draft, colorHex: event.target.value })}
            type="color"
            value={validColor ? draft.colorHex : '#64748b'}
          />
          <div className="swatches">
            {SWATCHES.map((color) => (
              <button
                aria-label={color}
                className={`swatch${draft.colorHex.toLowerCase() === color ? ' selected' : ''}`}
                key={color}
                onClick={() => setDraft({ ...draft, colorHex: color })}
                style={{ background: color }}
                type="button"
              />
            ))}
          </div>
        </div>
      </div>
      <div className="row">
        <span className="field-label">Icon</span>
        <button className="button button-secondary" onClick={() => setPicking(true)} type="button">
          Choose icon
        </button>
      </div>
      <div className="badge-preview">
        <span className="field-label">Preview</span>
        <div>
          <TeamBadge
            size="lg"
            team={{ name: draft.name.trim() || (team?.name ?? 'Team N'), colorHex: validColor ? draft.colorHex : '#64748b', iconKey: draft.iconKey, isDummy: false }}
          />
        </div>
      </div>
      {picking && (
        <IconPicker
          onClose={() => setPicking(false)}
          onPick={(key) => {
            setDraft({ ...draft, iconKey: key })
            setPicking(false)
          }}
          title="Team icon"
          value={draft.iconKey}
        />
      )}
    </Modal>
  )
}

export default function TeamsTab() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [editing, setEditing] = useState<TeamInfo | 'new' | null>(null)
  const [deleting, setDeleting] = useState<TeamInfo | null>(null)
  const name = (id: number) => s.players.find((p) => p.id === id)?.name ?? ''
  const groupOf = (teamId: number) => s.groups.find((g) => g.teamIds.includes(teamId))
  const teams = [...s.teams].sort((a, b) => Number(a.isDummy) - Number(b.isDummy) || a.name.localeCompare(b.name))

  return (
    <Card
      actions={
        <button className="button button-primary" onClick={() => setEditing('new')} type="button">
          Add team
        </button>
      }
      title={`Teams (${s.teams.filter((t) => !t.isDummy).length})`}
    >
      {teams.length === 0 ? (
        <EmptyState icon="👥" title="No teams yet." />
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Team</th>
                <th>Player 1</th>
                <th>Player 2</th>
                <th>Group</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {teams.map((team) => {
                const group = groupOf(team.id)
                if (team.isDummy) {
                  return (
                    <tr className="dummy-row" key={team.id}>
                      <td>
                        <TeamBadge team={team} />
                      </td>
                      <td colSpan={2}>No score entry; receives 2 points; always last</td>
                      <td>{group?.name ?? <span className="muted">No group</span>}</td>
                      <td>
                        <Pill tone="muted">Automatic</Pill>
                      </td>
                      <td />
                    </tr>
                  )
                }
                const complete = team.memberIds.length === 2
                return (
                  <tr key={team.id}>
                    <td>
                      <TeamBadge team={team} />
                    </td>
                    <td>{team.memberIds[0] !== undefined ? name(team.memberIds[0]) : <span className="muted">Empty slot</span>}</td>
                    <td>{team.memberIds[1] !== undefined ? name(team.memberIds[1]) : <span className="muted">Empty slot</span>}</td>
                    <td>{group?.name ?? <span className="muted">No group</span>}</td>
                    <td>{complete ? <Pill tone="good">Complete</Pill> : <Pill tone="warn">Incomplete</Pill>}</td>
                    <td>
                      <div className="admin-actions-cell">
                        <button className="button button-small button-secondary" onClick={() => setEditing(team)} type="button">
                          Edit
                        </button>
                        <button className="button button-small button-ghost" onClick={() => setDeleting(team)} type="button">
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
      {editing && <TeamDialog onClose={() => setEditing(null)} team={editing === 'new' ? null : editing} />}
      {deleting && (
        <ConfirmDialog
          busy={busy}
          confirmLabel="Delete team"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            void run(async () => {
              await api.deleteTeam(deleting.id)
              setDeleting(null)
            }, 'Team deleted')
          }
          title={`Delete ${deleting.name}?`}
        >
          <ul className="problem-list">
            <li>{groupOf(deleting.id) ? `The assignment to ${groupOf(deleting.id)?.name} is removed.` : 'The team is not in a group.'}</li>
            <li>{s.results.filter((r) => r.teamId === deleting.id).length} Duo result(s) will be deleted.</li>
            <li>{s.jokers.filter((j) => j.teamId === deleting.id).length} Duo Joker row(s) will be deleted.</li>
            <li>The players stay in the tournament without a team.</li>
          </ul>
        </ConfirmDialog>
      )}
    </Card>
  )
}
