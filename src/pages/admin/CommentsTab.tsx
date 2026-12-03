import { useState } from 'react'
import { api } from '../../lib/api'
import { useAction, useData } from '../../app/context'
import { Card, ConfirmDialog, EmptyState, Pill } from '../../components/ui'
import { formatDateTime } from '../../shared/format'
import type { CommentInfo } from '../../shared/model'

export default function CommentsTab() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [deleting, setDeleting] = useState<CommentInfo | null>(null)
  const enabled = s.tournament?.commentsEnabled ?? false

  return (
    <div className="stack">
      <Card title="Comments">
        <div className="row-between">
          <div className="row">
            <Pill tone={enabled ? 'good' : 'muted'}>{enabled ? 'Comments on' : 'Comments off'}</Pill>
            <span className="muted small">
              Off means players can't post and comments are hidden on the player pages and the TV, but kept in the database.
            </span>
          </div>
          <button
            className={`button ${enabled ? 'button-secondary' : 'button-primary'}`}
            disabled={busy}
            onClick={() => void run(() => api.setCommentsEnabled(!enabled), enabled ? 'Comments switched off' : 'Comments switched on')}
            type="button"
          >
            {enabled ? 'Switch comments off' : 'Switch comments on'}
          </button>
        </div>
      </Card>
      <Card title={`All comments (${s.comments.length})`}>
        {s.comments.length === 0 ? (
          <EmptyState icon="💬" title="No comments yet." />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Date/time</th>
                  <th>Comment</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {s.comments.map((comment) => (
                  <tr key={comment.id}>
                    <td className="nowrap">{formatDateTime(comment.createdAt)}</td>
                    <td style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{comment.body}</td>
                    <td>
                      <button className="button button-small button-ghost" onClick={() => setDeleting(comment)} type="button">
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {deleting && (
        <ConfirmDialog
          busy={busy}
          confirmLabel="Delete comment"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            void run(async () => {
              await api.deleteComment(deleting.id)
              setDeleting(null)
            }, 'Comment deleted')
          }
          title="Delete this comment?"
        >
          <blockquote style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{deleting.body}</blockquote>
        </ConfirmDialog>
      )}
    </div>
  )
}
