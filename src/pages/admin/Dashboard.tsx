import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import { useAction, useData, useToast } from '../../app/context'
import { Card, ConfirmDialog, Field, Glyph, IconPicker, Modal, ProgressBar } from '../../components/ui'
import { isCompleteRealTeam, tournamentProgress } from '../../shared/compute'
import { formatDateTime } from '../../shared/format'
import type { StateSnapshot } from '../../shared/model'
import { AdminPage, StatTile, errorText } from './AdminCommon'

/** Problems that block publishing (section 6). */
export function publishProblems(s: StateSnapshot): string[] {
  const problems: string[] = []
  const realTeams = s.teams.filter((t) => !t.isDummy)
  if (s.teams.length === 0) problems.push('There is no team yet.')
  if (s.groups.length === 0) problems.push('There is no group yet.')
  for (const team of realTeams) {
    if (team.memberIds.length !== 2) problems.push(`Team "${team.name}" does not have exactly 2 players.`)
  }
  const assigned = new Set(s.groups.flatMap((g) => g.teamIds))
  for (const team of s.teams) {
    if (!assigned.has(team.id)) problems.push(`Team "${team.name}" is not assigned to a group.`)
  }
  for (const group of s.groups) {
    if (group.teamIds.length !== 2) problems.push(`${group.name} does not have exactly 2 teams.`)
  }
  return problems
}

function CreateTournament() {
  const { busy, run } = useAction()
  const [name, setName] = useState('')
  const [iconKey, setIconKey] = useState('pinball')
  const [picking, setPicking] = useState(false)
  return (
    <Card title="Create a tournament">
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          void run(() => api.createTournament(name.trim(), iconKey), 'Draft tournament created')
        }}
      >
        <Field label="Tournament name">
          <input maxLength={120} onChange={(event) => setName(event.target.value)} required value={name} />
        </Field>
        <div className="row">
          <span className="field-label">Tournament icon</span>
          <Glyph iconKey={iconKey} className="admin-tournament-icon" />
          <button className="button button-secondary" onClick={() => setPicking(true)} type="button">
            Choose icon
          </button>
        </div>
        <div className="form-actions">
          <button className="button button-primary" disabled={busy || !name.trim()} type="submit">
            Create Draft tournament
          </button>
        </div>
      </form>
      {picking && (
        <IconPicker
          onClose={() => setPicking(false)}
          onPick={(key) => {
            setIconKey(key)
            setPicking(false)
          }}
          title="Tournament icon"
          value={iconKey}
        />
      )}
    </Card>
  )
}

function RenameDialog({ current, onClose }: { current: string; onClose: () => void }) {
  const { busy, run } = useAction()
  const [name, setName] = useState(current)
  async function save() {
    const ok = await run(async () => {
      await api.updateTournament({ name: name.trim() })
      return true
    }, 'Tournament renamed')
    if (ok) onClose()
  }
  return (
    <Modal
      footer={
        <>
          <button className="button button-secondary" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="button button-primary" disabled={busy || !name.trim()} onClick={() => void save()} type="button">
            Save
          </button>
        </>
      }
      onClose={onClose}
      title="Rename tournament"
    >
      <Field label="Tournament name">
        <input
          maxLength={120}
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

function DangerZone({ name }: { name: string }) {
  const { busy, run } = useAction()
  const toast = useToast()
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [token, setToken] = useState('')
  const [fetching, setFetching] = useState(false)

  async function toStepTwo() {
    if (fetching) return
    setFetching(true)
    try {
      const result = await api.deleteToken()
      setToken(result.deleteToken)
      setStep(2)
    } catch (error) {
      toast.error(errorText(error))
      setStep(0)
    } finally {
      setFetching(false)
    }
  }

  return (
    <Card className="danger-zone" title="Danger zone">
      <div className="row-between">
        <p className="muted">Delete the tournament and everything in it. The Tables and Game Types libraries are kept.</p>
        <button className="button button-danger" onClick={() => setStep(1)} type="button">
          Delete tournament
        </button>
      </div>
      {step === 1 && (
        <ConfirmDialog
          busy={fetching}
          confirmLabel="Continue"
          danger
          onCancel={() => setStep(0)}
          onConfirm={() => void toStepTwo()}
          title="Delete the tournament?"
        >
          <p>
            This deletes <b>everything</b> of this tournament: players, teams, groups, rounds, results, Jokers, comments, achievements and settings.
          </p>
          <p>Only the Tables and Game Types libraries are kept. This cannot be undone.</p>
        </ConfirmDialog>
      )}
      {step === 2 && (
        <ConfirmDialog
          busy={busy}
          confirmLabel="Delete tournament permanently"
          danger
          onCancel={() => setStep(0)}
          onConfirm={() =>
            void run(async () => {
              await api.deleteTournament(name, token)
              setStep(0)
            }, 'Tournament deleted')
          }
          title="Last check"
          typeToConfirm={name}
        >
          <p>The delete link expires after 5 minutes.</p>
        </ConfirmDialog>
      )}
    </Card>
  )
}

export default function Dashboard() {
  const { s, loaded } = useData()
  const { busy, run } = useAction()
  const [picking, setPicking] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const t = s.tournament

  const notices = s.admin
    ? (['event', 'admin'] as const).map((kind) => {
        const source = kind === 'event' ? s.admin?.eventPassword : s.admin?.adminPassword
        const label = kind === 'event' ? 'event' : 'admin'
        if (source === 'secret')
          return (
            <div className="notice notice-info" key={kind}>
              ℹ️ The {label} password is still the initial Cloudflare secret — change it in <Link to="/admin/settings">Settings</Link>.
            </div>
          )
        if (source === 'none')
          return (
            <div className="notice notice-bad" key={kind}>
              ⚠ No {label} password is configured. Add the {kind === 'event' ? 'EVENT_PASSWORD' : 'ADMIN_PASSWORD'} secret in Cloudflare.
            </div>
          )
        return null
      })
    : []

  if (!loaded) return <AdminPage title="Dashboard"><p className="muted">Loading…</p></AdminPage>

  if (!t) {
    return (
      <AdminPage title="Dashboard">
        {notices}
        <CreateTournament />
      </AdminPage>
    )
  }

  const problems = publishProblems(s)
  const realTeams = s.teams.filter((team) => !team.isDummy)
  const completeTeams = realTeams.filter(isCompleteRealTeam).length
  const activeRounds = s.rounds.filter((r) => r.status === 'active').length
  const cancelledRounds = s.rounds.length - activeRounds
  const progress = tournamentProgress(s)
  const pct = progress.total ? Math.round((progress.confirmed / progress.total) * 100) : 0

  return (
    <AdminPage title="Dashboard">
      {notices}
      <Card>
        <div className="admin-tournament-card">
          <Glyph iconKey={t.iconKey} className="admin-tournament-icon" />
          <div className="stack-sm" style={{ flex: 1 }}>
            <h2>{t.name}</h2>
            <span className="muted small">
              Created {formatDateTime(t.createdAt)} · {t.publishedAt ? `Published ${formatDateTime(t.publishedAt)}` : 'Not published yet (Draft)'}
            </span>
          </div>
          <div className="row">
            <button className="button button-secondary" onClick={() => setPicking(true)} type="button">
              Change icon
            </button>
            <button className="button button-secondary" onClick={() => setRenaming(true)} type="button">
              Rename
            </button>
          </div>
        </div>
      </Card>

      {t.status === 'draft' && (
        <Card title="Publishing">
          {problems.length > 0 ? (
            <div className="notice notice-warn">
              <div>
                <b>Before publishing:</b>
                <ul className="problem-list">
                  {problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className="notice notice-good">✓ Setup looks complete</div>
          )}
          <div className="form-actions">
            <button className="button button-primary" disabled={problems.length > 0 || busy} onClick={() => setConfirmPublish(true)} type="button">
              Publish tournament
            </button>
          </div>
        </Card>
      )}

      <div className="grid-tiles">
        <StatTile label="Players" value={s.players.length} />
        <StatTile label="Teams" value={`${completeTeams}/${realTeams.length}`} sub="complete / real" />
        <StatTile label="Groups" value={s.groups.length} />
        <StatTile label="Rounds" value={activeRounds} sub={`+ ${cancelledRounds} cancelled`} />
        <StatTile
          label="Jokers allocated"
          value={`${s.jokers.length} / ${s.players.length * t.maxJokersPerPlayer}`}
          sub={t.jokerAllocationOpen ? 'Allocation open' : 'Allocation closed'}
        />
      </div>

      <Card title="Progress">
        <p>
          {progress.confirmed} of {progress.total} group results confirmed · {progress.inProgress} in progress · {pct}%
        </p>
        <ProgressBar label="Group results confirmed" max={progress.total} value={progress.confirmed} />
      </Card>

      <Card title="Quick links">
        <div className="row">
          <Link className="button button-secondary" to="/admin/tournament/overview">
            Overview
          </Link>
          <Link className="button button-secondary" to="/admin/tournament/players">
            Players
          </Link>
          <Link className="button button-secondary" to="/admin/tournament/teams">
            Teams
          </Link>
          <Link className="button button-secondary" to="/admin/tournament/groups">
            Groups
          </Link>
          <Link className="button button-secondary" to="/admin/tournament/rounds">
            Rounds
          </Link>
          <Link className="button button-secondary" to="/admin/jokers">
            Jokers
          </Link>
          <Link className="button button-secondary" to="/admin/reports">
            Reports
          </Link>
          <a className="button button-secondary" href="/tv" rel="noopener" target="_blank">
            TV scoreboard ↗
          </a>
        </div>
      </Card>

      <DangerZone name={t.name} />

      {picking && (
        <IconPicker
          onClose={() => setPicking(false)}
          onPick={(key) => {
            setPicking(false)
            void run(() => api.updateTournament({ iconKey: key }), 'Tournament icon saved')
          }}
          title="Tournament icon"
          value={t.iconKey}
        />
      )}
      {renaming && <RenameDialog current={t.name} onClose={() => setRenaming(false)} />}
      {confirmPublish && (
        <ConfirmDialog
          busy={busy}
          confirmLabel="Publish"
          onCancel={() => setConfirmPublish(false)}
          onConfirm={() =>
            void run(async () => {
              await api.publish()
              setConfirmPublish(false)
            }, 'Tournament published')
          }
          title="Publish tournament"
        >
          <p>Publish this tournament? Players will immediately be able to access it. Joker allocation opens automatically.</p>
        </ConfirmDialog>
      )}
    </AdminPage>
  )
}
