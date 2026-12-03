import { useState } from 'react'
import { api } from '../../lib/api'
import { useAction, useData } from '../../app/context'
import { Card, ConfirmDialog, EmptyState, Field, Modal, Pill } from '../../components/ui'
import type { TableLibraryInfo } from '../../shared/model'
import { AdminPage } from './AdminCommon'

function RenameTable({ table, onClose }: { table: TableLibraryInfo; onClose: () => void }) {
  const { busy, run } = useAction()
  const [name, setName] = useState(table.name)
  async function save() {
    const ok = await run(async () => {
      await api.updateTable(table.id, { name: name.trim() })
      return true
    }, 'Table renamed')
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
      title="Rename Table"
    >
      <Field hint="Rounds keep their snapshot name." label="Table name">
        <input
          maxLength={80}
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

export default function TablesPage() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState<TableLibraryInfo | null>(null)
  const [deleting, setDeleting] = useState<TableLibraryInfo | null>(null)
  const list = [...s.tables].sort((a, b) => a.name.localeCompare(b.name))

  async function add() {
    const trimmed = name.trim()
    if (!trimmed) return
    const ok = await run(async () => {
      await api.createTable(trimmed)
      return true
    }, 'Table added')
    if (ok) setName('')
  }

  return (
    <AdminPage title="Tables">
      <p className="muted">The Tables library is kept across tournaments. Inactive Tables can't be chosen for new rounds.</p>
      <Card title="Add Table">
        <form
          className="inline-input"
          onSubmit={(event) => {
            event.preventDefault()
            void add()
          }}
        >
          <input aria-label="Table name" maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Table name" value={name} />
          <button className="button button-primary" disabled={busy || !name.trim()} type="submit">
            Add
          </button>
        </form>
      </Card>
      <Card title={`Tables (${list.length})`}>
        {list.length === 0 ? (
          <EmptyState icon="🎰" title="No Tables yet." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Status</th>
                  <th className="num">Used by rounds</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((table) => (
                  <tr className={table.isActive ? undefined : 'row-dimmed'} key={table.id}>
                    <td>{table.name}</td>
                    <td>{table.isActive ? <Pill tone="good">Active</Pill> : <Pill tone="muted">Inactive</Pill>}</td>
                    <td className="num">{table.usedByRounds}</td>
                    <td>
                      <div className="admin-actions-cell">
                        <button className="button button-small button-secondary" onClick={() => setRenaming(table)} type="button">
                          Rename
                        </button>
                        <button
                          className="button button-small button-secondary"
                          disabled={busy}
                          onClick={() => void run(() => api.updateTable(table.id, { isActive: !table.isActive }), table.isActive ? 'Table deactivated' : 'Table activated')}
                          type="button"
                        >
                          {table.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        {table.usedByRounds > 0 ? (
                          <span className="small muted">Used by rounds — deactivate it instead</span>
                        ) : (
                          <button className="button button-small button-ghost" onClick={() => setDeleting(table)} type="button">
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {renaming && <RenameTable onClose={() => setRenaming(null)} table={renaming} />}
      {deleting && (
        <ConfirmDialog
          busy={busy}
          confirmLabel="Delete Table"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            void run(async () => {
              await api.deleteTable(deleting.id)
              setDeleting(null)
            }, 'Table deleted')
          }
          title={`Delete ${deleting.name}?`}
        >
          <p>The Table is removed from the library.</p>
        </ConfirmDialog>
      )}
    </AdminPage>
  )
}
