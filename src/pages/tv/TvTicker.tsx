// TV comment ticker (17): the 5 newest comments scroll right → left in a
// seamless endless loop. "ago" texts refresh without restarting the animation.
import { useEffect, useState } from 'react'
import { timeAgo } from '../../shared/format'
import type { CommentInfo } from '../../shared/model'

export function TvTicker({ comments }: { comments: CommentInfo[] }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  const latest = comments.slice(0, 5)
  if (latest.length === 0) return null
  const chars = latest.reduce((sum, c) => sum + c.body.length + 20, 0)
  const seconds = Math.max(20, Math.round(chars / 12))
  // Restart the animation only when the set of comments changes.
  const trackKey = latest.map((c) => c.id).join('-')
  const items = latest.map((c) => (
    <span className="tv-tick-item" key={c.id}>
      💬 {c.body} <span className="tv-dim">· {timeAgo(c.createdAt, now)}</span>
    </span>
  ))
  return (
    <div aria-label="Latest comments" className="tv-ticker">
      <div className="tv-ticker-track" key={trackKey} style={{ animationDuration: `${seconds}s` }}>
        <div className="tv-ticker-half">{items}</div>
        <div aria-hidden="true" className="tv-ticker-half">
          {items}
        </div>
      </div>
    </div>
  )
}
