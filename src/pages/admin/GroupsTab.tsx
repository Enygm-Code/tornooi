import { useState } from 'react'
import { api } from '../../lib/api'
import { useAction, useData } from '../../app/context'
import { Card, ConfirmDialog, EmptyState, Modal, Field, Pill, TeamBadge } from '../../components/ui'
import { sortedGroups } from '../../shared/compute'
import type { GroupInfo } from '../../shared/model'

function RenameGroup({ group, onClose }: { group: GroupInfo; onClose: () => void }) {
  const { busy, run } = useAction()
  const [name, setName] = useState(group.name)
  async function save() {
    const ok = await run(async () => {
      await api.updateGroup(group.id, { name: name.trim() })
      return true
    }, 'Group renamed')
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
      title="Rename group"
    >
      <Field hint="Max 40 characters, unique." label="Group name">
        <input
          maxLength={40}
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

export default function GroupsTab() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [renaming, setRenaming] = useState<GroupInfo | null>(null)
  const [deleting, setDeleting] = useState<GroupInfo | null>(null)
  const groups = sortedGroups(s.groups)
  const groupOfTeam = new Map<number, GroupInfo>()
  for (const g of groups) for (const id of g.teamIds) groupOfTeam.set(id, g)
  const teams = [...s.teams].sort((a, b) => Number(a.isDummy) - Number(b.isDummy) || a.name.localeCompare(b.name))
  const unassigned = teams.filter((t) => !groupOfTeam.has(t.id))
  const notTwo = groups.filter((g) => g.teamIds.length !== 2)

  function assign(group: GroupInfo, slot: 0 | 1, teamId: number | null) {
    const ids: (number | null)[] = [group.teamIds[0] ?? null, group.teamIds[1] ?? null]
    ids[slot] = teamId
    const next = ids.filter((id): id is number => id !== null)
    if (next.length === 2 && next[0] === next[1]) return
    void run(() => api.updateGroup(group.id, { teamIds: next }), 'Group saved')
  }

  const impact = deleting
    ? {
        results: s.results.filter((r) => r.groupId === deleting.id).length,
        confirmed: s.roundGroups.filter((rg) => rg.groupId === deleting.id && rg.status === 'confirmed').length,
      }
    : null

  return (
    <div className="stack">
      <Card
        actions={
          <button className="button button-primary" disabled={busy} onClick={() => void run(() => api.createGroup(), 'Group added')} type="button">
            Add group
          </button>
        }
        title={`Groups (${groups.length})`}
      >
        <p className="muted small">Every group plays every round. Assign exactly 2 teams to each group.</p>
        {unassigned.length > 0 && (
          <div className="notice notice-warn">
            ⚠ Not in a group yet: {unassigned.map((t) => t.name).join(', ')}
          </div>
        )}
        {notTwo.length > 0 && (
          <div className="notice notice-warn">⚠ Groups without 2 teams: {notTwo.map((g) => g.name).join(', ')}</div>
        )}
      </Card>
      {groups.length === 0 ? (
        <EmptyState icon="🗂️" title="No groups yet." />
      ) : (
        <div className="grid-2">
          {groups.map((group) => (
            <Card
              actions={
                <>
                  <button className="button button-small button-secondary" onClick={() => setRenaming(group)} type="button">
                    Rename
                  </button>
                  <button className="button button-small button-ghost" onClick={() => setDeleting(group)} type="button">
                    Delete
                  </button>
                </>
              }
              className="group-admin-card"
              key={group.id}
              title={
                <span className="row">
                  {group.name} {group.teamIds.length === 2 ? <Pill tone="good">2 teams</Pill> : <Pill tone="warn">{group.teamIds.length} of 2 teams</Pill>}
                </span>
              }
            >
              {([0, 1] as const).map((slot) => {
                const current = group.teamIds[slot] ?? null
                const other = group.teamIds[slot === 0 ? 1 : 0] ?? null
                return (
                  <Field key={slot} label={`Team ${slot + 1}`}>
                    <select disabled={busy} onChange={(event) => assign(group, slot, event.target.value ? Number(event.target.value) : null)} value={current ?? ''}>
                      <option value="">— No team —</option>
                      {teams
                        .filter((t) => t.id !== other)
                        .map((t) => {
                          const inGroup = groupOfTeam.get(t.id)
                          const incomplete = !t.isDummy && t.memberIds.length !== 2
                          return (
                            <option key={t.id} value={t.id}>
                              {t.name}
                              {incomplete ? ' (incomplete)' : ''}
                              {inGroup && inGroup.id !== group.id ? ` — currently in ${inGroup.name}` : ''}
                            </option>
                          )
                        })}
                    </select>
                  </Field>
                )
              })}
              <div className="row">
                {group.teamIds.map((id) => (
                  <TeamBadge key={id} size="sm" team={s.teams.find((t) => t.id === id)} />
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
      {renaming && <RenameGroup group={renaming} onClose={() => setRenaming(null)} />}
      {deleting && impact && (
        <ConfirmDialog
          busy={busy}
          confirmLabel="Delete group"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            void run(async () => {
              await api.deleteGroup(deleting.id)
              setDeleting(null)
            }, 'Group deleted')
          }
          title={`Delete ${deleting.name}?`}
        >
          <ul className="problem-list">
            <li>Its {deleting.teamIds.length} team assignment(s) are removed (the teams are kept).</li>
            <li>{impact.results} result(s) of this group will be deleted.</li>
            <li>{impact.confirmed} confirmed round result(s) of this group will be lost.</li>
            <li>The group's status in every round is deleted.</li>
          </ul>
        </ConfirmDialog>
      )}
    </div>
  )
}
