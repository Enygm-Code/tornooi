import { useState, type FormEvent } from 'react'
import { api } from '../../lib/api'
import { useAction, useData, useSession, useToast } from '../../app/context'
import { Card, EmptyState, Field } from '../../components/ui'
import { sortedRounds } from '../../shared/compute'
import {
  THEME_KEYS,
  THEME_LABELS,
  TV_VIEWS,
  type ScrollMode,
  type ThemeKey,
  type TvConfig,
  type TvSlide,
  type TvView,
} from '../../shared/model'
import { AdminPage, errorText } from './AdminCommon'

const VIEW_LABELS: Record<TvView, string> = { allround: 'Allround', best_single: 'Best Single', best_team: 'Best Team' }
const SLIDE_LABELS: Record<TvSlide, string> = { ...VIEW_LABELS, spotlight: 'Spotlight' }

function PasswordCard({ kind }: { kind: 'event' | 'admin' }) {
  const { setSession } = useSession()
  const toast = useToast()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    if (next.length < 8) return setError('The new password must be at least 8 characters.')
    if (next !== repeat) return setError('The new passwords do not match.')
    if (next === current) return setError('The new password must be different from the current one.')
    setBusy(true)
    try {
      await api.changePassword(kind, current, next, repeat)
      setCurrent('')
      setNext('')
      setRepeat('')
      toast.success(kind === 'event' ? 'Event password changed. Every device is logged out.' : 'Admin password changed.')
      if (kind === 'event') setSession({ eventAuthenticated: false, adminAuthenticated: false })
      else setSession({ eventAuthenticated: true, adminAuthenticated: false })
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  const label = kind === 'event' ? 'Event password' : 'Admin password'
  return (
    <Card title={label}>
      <form className="stack-sm" onSubmit={submit}>
        <p className="small muted">
          {kind === 'event'
            ? 'Everyone needs this password. Changing it logs out every device, including this one.'
            : 'Needed for all admin changes. Changing it logs out every admin session, including this one. It must differ from the event password.'}
        </p>
        <Field label="Current password">
          <input autoComplete="current-password" onChange={(event) => setCurrent(event.target.value)} required type="password" value={current} />
        </Field>
        <Field hint="At least 8 characters." label="New password">
          <input autoComplete="new-password" minLength={8} onChange={(event) => setNext(event.target.value)} required type="password" value={next} />
        </Field>
        <Field label="Repeat new password">
          <input autoComplete="new-password" onChange={(event) => setRepeat(event.target.value)} required type="password" value={repeat} />
        </Field>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button className="button button-primary" disabled={busy || !current || !next || !repeat} type="submit">
            {busy ? 'Saving…' : `Change ${kind} password`}
          </button>
        </div>
      </form>
    </Card>
  )
}

function clampInt(text: string, min: number, max: number, fallback: number): number {
  const n = Number(text)
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback
}

function ThemesCard() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [playerTheme, setPlayerTheme] = useState<ThemeKey>(s.settings.playerThemeDefault)
  const [tvTheme, setTvTheme] = useState<ThemeKey>(s.settings.tvTheme)
  const [tv, setTv] = useState<TvConfig>(() => ({ ...s.settings.tv, slideIntervals: { ...s.settings.tv.slideIntervals } }))
  const [error, setError] = useState('')
  const rounds = sortedRounds(s.rounds)

  function toggleView(view: TvView, on: boolean) {
    const views = on ? TV_VIEWS.filter((v) => v === view || tv.views.includes(v)) : tv.views.filter((v) => v !== view)
    if (views.length === 0) return setError('At least one TV screen must stay on.')
    setError('')
    setTv({ ...tv, views })
  }

  async function save() {
    setError('')
    if (tv.views.length === 0) return setError('At least one TV screen must stay on.')
    if (tv.scrollMode === 'round' && tv.scrollRoundId === null) return setError('Choose the round to scroll to.')
    await run(() => api.updateSettings({ playerThemeDefault: playerTheme, tvTheme, tv }), 'Settings saved')
  }

  return (
    <Card title="Themes & TV">
      <div className="form-grid">
        <Field hint="Players can still pick their own theme." label="Default player theme">
          <select onChange={(event) => setPlayerTheme(event.target.value as ThemeKey)} value={playerTheme}>
            {THEME_KEYS.map((key) => (
              <option key={key} value={key}>
                {THEME_LABELS[key]}
              </option>
            ))}
          </select>
        </Field>
        <Field hint="Independent of the player theme." label="TV theme">
          <select onChange={(event) => setTvTheme(event.target.value as ThemeKey)} value={tvTheme}>
            {THEME_KEYS.map((key) => (
              <option key={key} value={key}>
                {THEME_LABELS[key]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="stack-sm" style={{ marginTop: 14 }}>
        <span className="field-label">TV screens</span>
        <div className="row">
          {TV_VIEWS.map((view) => (
            <label className="check" key={view}>
              <input checked={tv.views.includes(view)} onChange={(event) => toggleView(view, event.target.checked)} type="checkbox" />
              {VIEW_LABELS[view]}
            </label>
          ))}
        </div>
        <label className="check">
          <input checked={tv.rotate} onChange={(event) => setTv({ ...tv, rotate: event.target.checked })} type="checkbox" />
          Rotate screens automatically
        </label>
        <label className="check">
          <input checked={tv.spotlight} onChange={(event) => setTv({ ...tv, spotlight: event.target.checked })} type="checkbox" />
          Spotlight after each completed round
        </label>
      </div>

      <div className="stack-sm" style={{ marginTop: 14 }}>
        <span className="field-label">Rotation interval</span>
        <div className="row">
          <label className="check">
            <input checked={!tv.individualIntervals} name="interval-mode" onChange={() => setTv({ ...tv, individualIntervals: false })} type="radio" />
            Same for every screen
          </label>
          <label className="check">
            <input checked={tv.individualIntervals} name="interval-mode" onChange={() => setTv({ ...tv, individualIntervals: true })} type="radio" />
            Per screen
          </label>
        </div>
        {!tv.individualIntervals ? (
          <label className="row">
            <input
              max={30}
              min={5}
              onChange={(event) => setTv({ ...tv, intervalSeconds: clampInt(event.target.value, 5, 30, tv.intervalSeconds) })}
              style={{ width: 90 }}
              type="number"
              value={tv.intervalSeconds}
            />
            <span className="muted">seconds (5–30)</span>
          </label>
        ) : (
          <div className="form-grid">
            {(Object.keys(SLIDE_LABELS) as TvSlide[]).map((slide) => (
              <Field hint="5–30 seconds" key={slide} label={SLIDE_LABELS[slide]}>
                <input
                  max={30}
                  min={5}
                  onChange={(event) =>
                    setTv({
                      ...tv,
                      slideIntervals: { ...tv.slideIntervals, [slide]: clampInt(event.target.value, 5, 30, tv.slideIntervals[slide]) },
                    })
                  }
                  type="number"
                  value={tv.slideIntervals[slide]}
                />
              </Field>
            ))}
          </div>
        )}
      </div>

      <div className="form-grid" style={{ marginTop: 14 }}>
        <Field hint="5–60" label="Entries shown per screen">
          <input
            max={60}
            min={5}
            onChange={(event) => setTv({ ...tv, maxEntries: clampInt(event.target.value, 5, 60, tv.maxEntries) })}
            type="number"
            value={tv.maxEntries}
          />
        </Field>
        <Field label="Scroll position of the rounds">
          <select onChange={(event) => setTv({ ...tv, scrollMode: event.target.value as ScrollMode })} value={tv.scrollMode}>
            <option value="latest_confirmed">Latest round with confirmed scores</option>
            <option value="round">Specific round</option>
            <option value="far_right">Far right</option>
          </select>
        </Field>
        {tv.scrollMode === 'round' && (
          <Field label="Round">
            <select onChange={(event) => setTv({ ...tv, scrollRoundId: event.target.value ? Number(event.target.value) : null })} value={tv.scrollRoundId ?? ''}>
              <option value="">— Choose —</option>
              {rounds.map((round) => (
                <option key={round.id} value={round.id}>
                  Round {round.roundNumber}: {round.gameTypeName}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <a className="button button-secondary" href="/tv" rel="noopener" target="_blank">
          Open TV scoreboard ↗
        </a>
        <button className="button button-primary" disabled={busy} onClick={() => void save()} type="button">
          Save settings
        </button>
      </div>
    </Card>
  )
}

export default function SettingsPage() {
  const { s, loaded } = useData()
  return (
    <AdminPage title="Settings">
      <div className="grid-2">
        <PasswordCard kind="event" />
        <PasswordCard kind="admin" />
      </div>
      {!loaded ? (
        <p className="muted">Loading…</p>
      ) : s.tournament ? (
        <ThemesCard key={s.tournament.id} />
      ) : (
        <Card title="Themes & TV">
          <EmptyState icon="📺" title="Create a tournament first to set themes and TV options." />
        </Card>
      )}
    </AdminPage>
  )
}
