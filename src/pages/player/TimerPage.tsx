import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useData, useLang, useMe, useT } from '../../app/context'
import { resultFor } from '../../components/CrossTable'
import { Spinner } from '../../components/ui'
import {
  capTimeMs,
  effectiveSettings,
  groupParticipants,
  groupStatus,
  lookups,
  playerRoundTitle,
  sortedGroups,
} from '../../shared/compute'
import { formatTime } from '../../shared/format'
import { timerKindFor, type Lang, type TimerKind } from '../../shared/gameTypes'
import type { RoundInfo } from '../../shared/model'
import '../../styles/score.css'

// ------------------------------------------------------------------ sound, speech, wake lock

function useTimerEffects(lang: Lang) {
  const audio = useRef<AudioContext | null>(null)

  /** Audio and speech must be unlocked from a user gesture (first tap). */
  const unlock = useCallback(() => {
    if (!audio.current && typeof window.AudioContext === 'function') {
      try {
        audio.current = new window.AudioContext()
      } catch {
        audio.current = null
      }
    }
    void audio.current?.resume().catch(() => undefined)
    if ('speechSynthesis' in window && !window.speechSynthesis.speaking) {
      // An empty utterance inside the gesture unlocks speech on iOS.
      const warmup = new SpeechSynthesisUtterance('')
      warmup.volume = 0
      window.speechSynthesis.speak(warmup)
    }
  }, [])

  /** Loud square-wave beeps (~1760 Hz). */
  const beep = useCallback((count: number, length = 0.18, gap = 0.25) => {
    const ctx = audio.current
    if (!ctx) return
    const start = ctx.currentTime + 0.01
    for (let i = 0; i < count; i += 1) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const begin = start + i * gap
      osc.type = 'square'
      osc.frequency.value = 1760
      gain.gain.setValueAtTime(0.0001, begin)
      gain.gain.exponentialRampToValueAtTime(0.5, begin + 0.01)
      gain.gain.setValueAtTime(0.5, begin + length - 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, begin + length)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(begin)
      osc.stop(begin + length + 0.01)
    }
  }, [])

  const speak = useCallback(
    (text: string) => {
      if (!('speechSynthesis' in window)) return
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = lang === 'nl' ? 'nl-BE' : 'en-GB'
      utterance.rate = 1.1
      window.speechSynthesis.speak(utterance)
    },
    [lang],
  )

  useEffect(
    () => () => {
      void audio.current?.close().catch(() => undefined)
      if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    },
    [],
  )
  return { unlock, beep, speak }
}

function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined
    let lock: WakeLockSentinel | null = null
    let alive = true
    const acquire = async () => {
      try {
        const next = await navigator.wakeLock.request('screen')
        if (!alive) void next.release()
        else lock = next
      } catch {
        // Optional browser capability.
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible' && (!lock || lock.released)) void acquire()
    }
    void acquire()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
      void lock?.release().catch(() => undefined)
    }
  }, [active])
}

/** Re-renders every animation frame while active; returns performance.now(). */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    if (!active) return undefined
    let frame = 0
    const loop = () => {
      setNow(performance.now())
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [active])
  return now
}

// ------------------------------------------------------------------ dial

function Dial({
  progress,
  tone,
  time,
  hint,
  flash,
  onTap,
  label,
}: {
  progress: number
  tone: 'normal' | 'warn' | 'danger'
  time: string
  hint: string
  flash?: string | null
  onTap: () => void
  label: string
}) {
  const pct = Math.max(0, Math.min(100, progress))
  return (
    <button
      aria-label={label}
      className={`timer-dial timer-dial-${tone}${flash ? ' timer-dial-flash' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onTap()
        }
      }}
      onPointerDown={(event) => {
        event.preventDefault()
        onTap()
      }}
      type="button"
    >
      <svg aria-hidden="true" className="timer-ring" viewBox="0 0 240 240">
        <circle className="timer-ring-track" cx="120" cy="120" r="108" />
        <circle
          className="timer-ring-progress"
          cx="120"
          cy="120"
          pathLength={100}
          r="108"
          strokeDasharray={`${pct} 100`}
        />
      </svg>
      <span className="timer-dial-inner">
        <span className="timer-time" role="timer">
          {time}
        </span>
        <span className="timer-hint">{flash ?? hint}</span>
      </span>
    </button>
  )
}

// ------------------------------------------------------------------ page

export default function TimerPage() {
  const t = useT()
  const { s, loaded } = useData()
  const { roundId } = useParams()
  const round = s.rounds.find((r) => r.id === Number(roundId))
  if (!loaded) return <Spinner label={t('common.loading')} />
  const kind = round ? timerKindFor(round.ruleKind) : null
  if (!round || !kind) {
    return (
      <div className="card">
        <p>{t('timer.notAvailable')}</p>
      </div>
    )
  }
  return (
    <div className="stack timer-page">
      <Link className="score-back" to={`/rounds/${round.id}`}>
        {t('timer.back')}
      </Link>
      <header>
        <h1>{t(`timer.${kind}`)}</h1>
        <p className="muted">{t('ri.title', { n: round.roundNumber, title: playerRoundTitle(round) })}</p>
      </header>
      <TimerBody kind={kind} round={round} />
    </div>
  )
}

function TimerBody({ kind, round }: { kind: TimerKind; round: RoundInfo }) {
  if (kind === 'switch') return <SwitchTimer round={round} />
  if (kind === 'countdown') return <CountdownTimer round={round} />
  return <Stopwatch round={round} />
}

function intSetting(round: RoundInfo, key: string, fallback: number): number {
  const value = effectiveSettings(round)[key]
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

// ---- switch timer (duo_switch)

function SwitchTimer({ round }: { round: RoundInfo }) {
  const t = useT()
  const lang = useLang()
  const { unlock, beep } = useTimerEffects(lang)
  const intervalMs = intSetting(round, 'switch_interval_seconds', 10) * 1000
  const [clock, setClock] = useState<{ origin: number | null; paused: number; interval: number }>({
    origin: null,
    paused: 0,
    interval: intervalMs,
  })
  // Restart when the admin changes the interval.
  if (clock.interval !== intervalMs) {
    setClock({ origin: clock.origin === null ? null : performance.now(), paused: 0, interval: intervalMs })
  }
  const running = clock.origin !== null
  const now = useNow(running)
  useWakeLock(running)
  const elapsed = running ? now - (clock.origin as number) : clock.paused
  const switches = Math.floor(elapsed / intervalMs)
  const remaining = intervalMs - (elapsed % intervalMs)

  const marks = useRef({ beepCycle: -1, switches: 0 })
  const [flashUntil, setFlashUntil] = useState(0)
  useEffect(() => {
    marks.current = { beepCycle: -1, switches: 0 }
  }, [intervalMs])
  useEffect(() => {
    if (!running) return
    if (remaining <= 500 && marks.current.beepCycle !== switches) {
      marks.current.beepCycle = switches
      beep(2, 0.16, 0.25)
    }
    if (switches > marks.current.switches) {
      marks.current.switches = switches
      setFlashUntil(performance.now() + 1200)
    }
  }, [running, remaining, switches, beep])

  const start = () => {
    unlock()
    if (running) return
    setClock((c) => ({ ...c, origin: performance.now() - c.paused }))
  }
  const pause = () => setClock((c) => (c.origin === null ? c : { ...c, origin: null, paused: performance.now() - c.origin }))
  const reset = () => {
    marks.current = { beepCycle: -1, switches: 0 }
    setFlashUntil(0)
    setClock((c) => ({ ...c, origin: null, paused: 0 }))
  }
  const toggle = () => (running ? pause() : start())
  const shown = Math.max(0, remaining)
  const time = `${Math.floor(shown / 1000)},${String(Math.floor((shown % 1000) / 10)).padStart(2, '0')}`
  const flash = now < flashUntil ? t('timer.switchNow') : null

  return (
    <section className="card timer-card">
      <p className="muted">{t('timer.everyN', { n: intervalMs / 1000 })}</p>
      <Dial
        flash={flash}
        hint={running ? t('timer.tapPause') : clock.paused > 0 ? t('timer.tapResume') : t('timer.tapStart')}
        label={t('timer.dial')}
        onTap={toggle}
        progress={(remaining / intervalMs) * 100}
        time={time}
        tone={remaining <= 500 && running ? 'danger' : 'normal'}
      />
      <p className="timer-counter" aria-live="polite">
        {t('timer.switches', { n: switches })}
      </p>
      <div className="row timer-controls">
        {running ? (
          <button className="button button-secondary button-large" onClick={pause} type="button">
            {t('timer.pause')}
          </button>
        ) : (
          <button className="button button-primary button-large" onClick={start} type="button">
            {clock.paused > 0 ? t('timer.resume') : t('timer.start')}
          </button>
        )}
        <button className="button button-ghost button-large" onClick={reset} type="button">
          {t('timer.reset')}
        </button>
      </div>
    </section>
  )
}

// ---- countdown (one_minute)

function CountdownTimer({ round }: { round: RoundInfo }) {
  const t = useT()
  const lang = useLang()
  const { unlock, beep, speak } = useTimerEffects(lang)
  const durationMs = intSetting(round, 'duration_seconds', 60) * 1000
  const [origin, setOrigin] = useState<number | null>(null)
  const [finished, setFinished] = useState(false)
  const running = origin !== null && !finished
  const now = useNow(running)
  useWakeLock(running)
  const remaining = origin === null ? durationMs : finished ? 0 : Math.max(0, durationMs - (now - origin))
  const wholeSeconds = Math.ceil(remaining / 1000)

  const spoken = useRef<number | null>(null)
  useEffect(() => {
    if (!running) return
    if (remaining <= 0) {
      setFinished(true)
      beep(3, 0.22, 0.3)
      window.setTimeout(() => speak(t('timer.spokenStop')), 950)
      return
    }
    if (wholeSeconds <= 10 && wholeSeconds >= 1 && spoken.current !== wholeSeconds) {
      spoken.current = wholeSeconds
      speak(String(wholeSeconds))
    }
  }, [running, remaining, wholeSeconds, beep, speak, t])

  const tap = () => {
    unlock()
    if (running) return // Taps while running are ignored.
    spoken.current = null
    setFinished(false)
    setOrigin(performance.now())
  }
  const reset = () => {
    spoken.current = null
    setFinished(false)
    setOrigin(null)
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  }
  const tone = running && remaining <= 3000 ? 'danger' : running && remaining <= 10000 ? 'warn' : 'normal'

  return (
    <section className="card timer-card">
      <p className="muted">{t('timer.durationN', { n: durationMs / 1000 })}</p>
      <Dial
        flash={finished ? t('timer.timeUp') : null}
        hint={running ? t('timer.running') : finished ? t('timer.tapAgain') : t('timer.tapStart')}
        label={t('timer.dial')}
        onTap={tap}
        progress={(remaining / durationMs) * 100}
        time={formatTime(wholeSeconds * 1000)}
        tone={finished ? 'danger' : tone}
      />
      {finished && (
        <p className="timer-alert" role="alert">
          {t('timer.timeUp')}
        </p>
      )}
      <div className="row timer-controls">
        <button className="button button-ghost button-large" onClick={reset} type="button">
          {t('timer.reset')}
        </button>
      </div>
    </section>
  )
}

// ---- stopwatch (rush_to_target, start_mission, start_multiball)

function Stopwatch({ round }: { round: RoundInfo }) {
  const t = useT()
  const lang = useLang()
  const { unlock, beep } = useTimerEffects(lang)
  const capMs = capTimeMs(round)
  const [clock, setClock] = useState<{ origin: number | null; acc: number; limit: boolean }>({
    origin: null,
    acc: 0,
    limit: false,
  })
  const running = clock.origin !== null
  const now = useNow(running)
  useWakeLock(running)
  const elapsed = Math.min(capMs, clock.acc + (running ? now - (clock.origin as number) : 0))

  useEffect(() => {
    if (running && elapsed >= capMs) {
      setClock({ origin: null, acc: capMs, limit: true })
      beep(3, 0.22, 0.3)
    }
  }, [running, elapsed, capMs, beep])

  const tap = () => {
    unlock()
    if (running) {
      setClock((c) => ({ origin: null, acc: Math.min(capMs, c.acc + performance.now() - (c.origin as number)), limit: false }))
      beep(1, 0.08)
    } else {
      if (clock.acc >= capMs) return
      setClock((c) => ({ ...c, origin: performance.now() }))
      beep(1, 0.18)
    }
  }
  const reset = () => setClock({ origin: null, acc: 0, limit: false })

  return (
    <section className="card timer-card">
      <p className="muted">{t('timer.cap', { time: formatTime(capMs) })}</p>
      <Dial
        flash={clock.limit ? t('timer.limitReached') : null}
        hint={running ? t('timer.tapStop') : clock.acc > 0 ? t('timer.tapContinue') : t('timer.tapStart')}
        label={t('timer.dial')}
        onTap={tap}
        progress={(elapsed / capMs) * 100}
        time={formatTime(elapsed)}
        tone={clock.limit ? 'danger' : 'normal'}
      />
      {clock.limit && (
        <p className="timer-alert" role="alert">
          {t('timer.limitReached')}
        </p>
      )}
      <div className="row timer-controls">
        <button className="button button-ghost button-large" disabled={running} onClick={reset} type="button">
          {t('timer.reset')}
        </button>
      </div>
      {!running && elapsed >= 1000 && <UseTime round={round} timeMs={Math.floor(elapsed / 1000) * 1000} />}
    </section>
  )
}

function UseTime({ round, timeMs }: { round: RoundInfo; timeMs: number }) {
  const t = useT()
  const { s } = useData()
  const { playerId } = useMe()
  const navigate = useNavigate()
  const options = useMemo(() => {
    if (round.status !== 'active' || s.tournament?.status !== 'published') return []
    return sortedGroups(s.groups)
      .filter((g) => {
        const status = groupStatus(s, round.id, g.id)
        return lookups(s).roundGroup(round.id, g.id) && (status === 'not_started' || status === 'in_progress')
      })
      .map((g) => ({
        group: g,
        participants: groupParticipants(s, round, g.id).map((p) => ({
          p,
          hasTime: !!resultFor(s, round.id, g.id, p),
          name:
            p.kind === 'team'
              ? `${lookups(s).teamById.get(p.id)?.name ?? ''} (${p.playerIds.map((id) => lookups(s).playerById.get(id)?.name ?? '').join(' & ')})`
              : lookups(s).playerById.get(p.id)?.name ?? '',
        })),
      }))
      .filter((entry) => entry.participants.length > 0)
  }, [round, s])

  const all = options.flatMap((o) => o.participants.map((x) => ({ ...x, groupId: o.group.id })))
  const defaultValue = (() => {
    const free = all.find((x) => !x.hasTime)
    if (free) return `${free.groupId}:${free.p.id}`
    const mine = all.find((x) => playerId !== null && x.p.playerIds.includes(playerId))
    return mine ? `${mine.groupId}:${mine.p.id}` : all[0] ? `${all[0].groupId}:${all[0].p.id}` : ''
  })()
  const [choice, setChoice] = useState<string | null>(null)
  const value = choice !== null && all.some((x) => `${x.groupId}:${x.p.id}` === choice) ? choice : defaultValue

  return (
    <div className="timer-use">
      <h2>{t('timer.useTime', { time: formatTime(timeMs) })}</h2>
      {all.length === 0 ? (
        <p className="muted">{t('timer.noOpenGroups')}</p>
      ) : (
        <div className="row">
          <label className="field timer-use-select">
            <span className="field-label">{t('timer.forWhom')}</span>
            <select onChange={(event) => setChoice(event.target.value)} value={value}>
              {options.map((o) => (
                <optgroup key={o.group.id} label={o.group.name}>
                  {o.participants.map((x) => (
                    <option key={`${o.group.id}:${x.p.id}`} value={`${o.group.id}:${x.p.id}`}>
                      {x.name}
                      {x.hasTime ? ' ✓' : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <button
            className="button button-primary"
            disabled={!value}
            onClick={() => {
              const [groupId, participantId] = value.split(':').map(Number)
              navigate(`/rounds/${round.id}/score/${groupId}`, { state: { prefill: { participantId, timeMs } } })
            }}
            type="button"
          >
            {t('timer.fillIn')}
          </button>
        </div>
      )}
    </div>
  )
}
