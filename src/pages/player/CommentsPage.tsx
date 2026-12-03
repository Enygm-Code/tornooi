import { useEffect, useState } from 'react'
import { useAction, useData, useMe, useT } from '../../app/context'
import { EmptyState } from '../../components/ui'
import { api } from '../../lib/api'
import { formatDayTime } from '../../shared/format'
import { PageTitle } from './playerShared'

const MAX_CHARS = 255
const COOLDOWN_MS = 30_000
const LAST_POST_KEY = 'tz-comment-last'

function lastPostAt(): number {
  try {
    return Number(localStorage.getItem(LAST_POST_KEY)) || 0
  } catch {
    return 0
  }
}

/** Seconds left of the 30 s client cooldown, ticking once per second. */
function useCooldown(): [number, () => void] {
  const [last, setLast] = useState(lastPostAt)
  const [now, setNow] = useState(() => Date.now())
  const left = Math.max(0, Math.ceil((last + COOLDOWN_MS - now) / 1000))
  useEffect(() => {
    if (left <= 0) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [left])
  return [
    left,
    () => {
      const at = Date.now()
      try {
        localStorage.setItem(LAST_POST_KEY, String(at))
      } catch {
        // Private mode: the cooldown then only lasts for this page view.
      }
      setLast(at)
      setNow(at)
    },
  ]
}

export default function CommentsPage() {
  const t = useT()
  const { s, loaded } = useData()
  const { playerId } = useMe()
  const { busy, run } = useAction()
  const [text, setText] = useState('')
  const [cooldown, startCooldown] = useCooldown()

  if (!loaded) return <p className="muted">{t('common.loading')}</p>

  const title = <PageTitle>{t('nav.comments')}</PageTitle>
  if (!s.commentsEnabled) {
    return (
      <div className="stack">
        {title}
        <p className="notice">{t('comments.off')}</p>
      </div>
    )
  }

  const length = [...text].length
  const left = MAX_CHARS - length
  const trimmed = text.trim()
  const canPost = trimmed.length > 0 && left >= 0 && cooldown === 0 && !busy

  async function post() {
    if (!canPost) return
    const result = await run(() => api.postComment(trimmed, playerId), t('comments.posted'))
    if (result) {
      setText('')
      startCooldown()
    }
  }

  return (
    <div className="stack">
      {title}
      <p className="muted">{t('comments.intro')}</p>
      <form
        className="card stack-sm comment-form"
        onSubmit={(event) => {
          event.preventDefault()
          void post()
        }}
      >
        <label className="sr-only" htmlFor="comment-text">
          {t('comments.label')}
        </label>
        <textarea
          id="comment-text"
          onChange={(event) => {
            // Never allow more than 255 code points.
            const chars = [...event.target.value]
            setText(chars.length > MAX_CHARS ? chars.slice(0, MAX_CHARS).join('') : event.target.value)
          }}
          placeholder={t('comments.placeholder')}
          rows={3}
          value={text}
        />
        <div className="row-between">
          <span className={`small ${left <= 20 ? 'text-bad' : 'muted'}`}>{t('comments.left', { n: left })}</span>
          <button className="button button-primary" disabled={!canPost} type="submit">
            {cooldown > 0 ? t('comments.postWait', { n: cooldown }) : t('comments.post')}
          </button>
        </div>
      </form>
      {s.comments.length === 0 ? (
        <EmptyState icon="💬" title={t('comments.empty')} />
      ) : (
        <ul className="comment-list">
          {s.comments.map((comment) => (
            <li className="card comment-item" key={comment.id}>
              <p className="comment-body">{comment.body}</p>
              <span className="small muted">{formatDayTime(comment.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
