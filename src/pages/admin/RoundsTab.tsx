import { useState } from 'react'
import { api } from '../../lib/api'
import { useAction, useData } from '../../app/context'
import { Card, ConfirmDialog, EmptyState, Pill } from '../../components/ui'
import { RoundInfoButton } from '../../components/RoundInfoCard'
import { sortedRounds } from '../../shared/compute'
import { formatScore } from '../../shared/format'
import type { RoundInfo } from '../../shared/model'
import { extraBallLabel, playTypeSetup } from './AdminCommon'
import RoundEditor from './RoundEditor'

type Pending = { kind: 'cancel' | 'restore' | 'delete'; round: RoundInfo }

export default function RoundsTab() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [editing, setEditing] = useState<RoundInfo | 'new' | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const canAdd = s.gameTypes.some((g) => g.isActive) && s.tables.some((t) => t.isActive)
  const rounds = sortedRounds(s.rounds)

  async function confirm() {
    if (!pending) return
    const { kind, round } = pending
    await run(async () => {
      if (kind === 'cancel') await api.cancelRound(round.id)
      else if (kind === 'restore') await api.restoreRound(round.id)
      else await api.deleteRound(round.id, `ROUND ${round.roundNumber}`)
      setPending(null)
    }, kind === 'cancel' ? `Round ${round.roundNumber} cancelled` : kind === 'restore' ? `Round ${round.roundNumber} restored` : `Round ${round.roundNumber} deleted`)
  }

  return (
    <Card
      actions={
        <>
          <span className="muted">Next round number: {s.tournament?.nextRoundNumber ?? 1}</span>
          <button
            className="button button-primary"
            disabled={!canAdd}
            onClick={() => setEditing('new')}
            title={canAdd ? undefined : 'Add at least one active Game Type and one active Table first.'}
            type="button"
          >
            Add round
          </button>
        </>
      }
      title={`Rounds (${rounds.length})`}
    >
      {!canAdd && <div className="notice notice-info">ℹ️ Add at least one active Game Type and one active Table before adding rounds.</div>}
      {rounds.length === 0 ? (
        <EmptyState icon="🎯" title="No rounds yet." />
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>#</th>
                <th>Game Type</th>
                <th>Table</th>
                <th>Play type</th>
                <th>Extra balls</th>
                <th>Jokers allowed?</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rounds.map((round) => {
                const cancelled = round.status === 'cancelled'
                return (
                  <tr className={cancelled ? 'row-dimmed' : undefined} key={round.id}>
                    <td>
                      <b>{round.roundNumber}</b>
                    </td>
                    <td>
                      <div className="row">
                        <span>{round.gameTypeName}</span>
                        <RoundInfoButton round={round} />
                      </div>
                      {round.targetScore !== null && <div className="small muted">Target {formatScore(round.targetScore)}</div>}
                    </td>
                    <td>{round.tableName}</td>
                    <td className="nowrap">{playTypeSetup(round)}</td>
                    <td>{extraBallLabel(round.extraBallRule)}</td>
                    <td>{round.jokerEligible ? 'Yes' : 'No'}</td>
                    <td>{cancelled ? <Pill tone="bad">Cancelled</Pill> : <Pill tone="good">Active</Pill>}</td>
                    <td>
                      <div className="admin-actions-cell">
                        <button className="button button-small button-secondary" onClick={() => setEditing(round)} type="button">
                          Edit
                        </button>
                        {cancelled ? (
                          <button className="button button-small button-secondary" onClick={() => setPending({ kind: 'restore', round })} type="button">
                            Restore
                          </button>
                        ) : (
                          <button className="button button-small button-ghost" onClick={() => setPending({ kind: 'cancel', round })} type="button">
                            Cancel
                          </button>
                        )}
                        <button className="button button-small button-ghost" onClick={() => setPending({ kind: 'delete', round })} type="button">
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
      {editing && <RoundEditor onClose={() => setEditing(null)} round={editing === 'new' ? null : editing} />}
      {pending && (
        <ConfirmDialog
          busy={busy}
          confirmLabel={pending.kind === 'cancel' ? 'Cancel round' : pending.kind === 'restore' ? 'Restore round' : 'Delete round'}
          danger={pending.kind !== 'restore'}
          onCancel={() => setPending(null)}
          onConfirm={() => void confirm()}
          title={
            pending.kind === 'cancel'
              ? `Cancel round ${pending.round.roundNumber}?`
              : pending.kind === 'restore'
                ? `Restore round ${pending.round.roundNumber}?`
                : `Delete round ${pending.round.roundNumber}?`
          }
          typeToConfirm={pending.kind === 'delete' ? `ROUND ${pending.round.roundNumber}` : undefined}
        >
          {pending.kind === 'cancel' && (
            <p>The round stays visible with its results but gives no points. Its Jokers are returned to the players.</p>
          )}
          {pending.kind === 'restore' && <p>The round counts again. Returned Jokers are not restored automatically.</p>}
          {pending.kind === 'delete' && (
            <p>
              This deletes the round's configuration, results, statuses, confirmations and Jokers. The number {pending.round.roundNumber} is never
              reused.
            </p>
          )}
        </ConfirmDialog>
      )}
    </Card>
  )
}
