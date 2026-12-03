import { useState } from 'react'
import { api } from '../../lib/api'
import { useAction, useData } from '../../app/context'
import { Card, ConfirmDialog, EmptyState, Pill } from '../../components/ui'
import {
  EXTRA_BALL_LABELS,
  MEASUREMENT_LABELS,
  PLAY_TYPE_LABELS,
  RULE_KIND_LABELS,
  SETUP_LABELS,
  WINNING_METHOD_LABELS,
  isRuleKind,
} from '../../shared/gameTypes'
import type { GameTypeLibraryInfo } from '../../shared/model'
import { AdminPage, settingsSummary } from './AdminCommon'
import GameTypeEditor from './GameTypeEditor'

export default function GameTypesPage() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [editing, setEditing] = useState<GameTypeLibraryInfo | 'new' | null>(null)
  const [deleting, setDeleting] = useState<GameTypeLibraryInfo | null>(null)
  const list = [...s.gameTypes].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <AdminPage
      actions={
        <button className="button button-primary" onClick={() => setEditing('new')} type="button">
          Add Game Type
        </button>
      }
      title="Game Types"
    >
      <p className="muted">The Game Types library is kept across tournaments. Edits only apply to new rounds.</p>
      <Card>
        {list.length === 0 ? (
          <EmptyState icon="🎮" title="No Game Types yet." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Template</th>
                  <th>Play</th>
                  <th>Measure / win</th>
                  <th>Extra balls</th>
                  <th>Settings</th>
                  <th className="num">Rounds</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((g) => (
                  <tr className={g.isActive ? undefined : 'row-dimmed'} key={g.id}>
                    <td>
                      <b>{g.name}</b>
                      <div className="settings-summary">{g.shortDescription}</div>
                    </td>
                    <td className="nowrap">{isRuleKind(g.ruleKind) ? RULE_KIND_LABELS[g.ruleKind] : g.ruleKind}</td>
                    <td className="nowrap">
                      {PLAY_TYPE_LABELS[g.playType].en} · {SETUP_LABELS[g.tableGameSetup].en}
                    </td>
                    <td className="nowrap">
                      {MEASUREMENT_LABELS[g.measurement].en} / {WINNING_METHOD_LABELS[g.winningMethod].en}
                    </td>
                    <td>{EXTRA_BALL_LABELS[g.extraBallDefault].label.en}</td>
                    <td className="settings-summary">{settingsSummary(g.ruleKind, g.settings) || '—'}</td>
                    <td className="num">{g.usedByRounds}</td>
                    <td>{g.isActive ? <Pill tone="good">Active</Pill> : <Pill tone="muted">Inactive</Pill>}</td>
                    <td>
                      <div className="admin-actions-cell">
                        <button className="button button-small button-secondary" onClick={() => setEditing(g)} type="button">
                          Edit
                        </button>
                        <button
                          className="button button-small button-secondary"
                          disabled={busy}
                          onClick={() => void run(() => api.updateGameType(g.id, { isActive: !g.isActive }), g.isActive ? 'Game Type deactivated' : 'Game Type activated')}
                          type="button"
                        >
                          {g.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          className="button button-small button-ghost"
                          disabled={g.usedByRounds > 0}
                          onClick={() => setDeleting(g)}
                          title={g.usedByRounds > 0 ? 'Used by rounds — deactivate it instead' : undefined}
                          type="button"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing && <GameTypeEditor gameType={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          busy={busy}
          confirmLabel="Delete Game Type"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            void run(async () => {
              await api.deleteGameType(deleting.id)
              setDeleting(null)
            }, 'Game Type deleted')
          }
          title={`Delete ${deleting.name}?`}
        >
          <p>The Game Type is removed from the library. No round uses it.</p>
        </ConfirmDialog>
      )}
    </AdminPage>
  )
}
