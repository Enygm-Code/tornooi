// TV scoreboard (/tv, 1920×1080, English). Rotation state is kept apart from the
// polled data: a data refresh never changes the active slide, never restarts the
// rotation timer and never remounts the board.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useApplyTheme, useData } from '../../app/context'
import { Glyph } from '../../components/ui'
import { computeSpotlight, podiumPage, spotlightRound } from '../../shared/compute'
import { slideSeconds, type TvSlide, type TvView } from '../../shared/model'
import { TvBoard } from './TvBoard'
import { TvPodium } from './TvPodium'
import { TvSpotlight } from './TvSpotlight'
import { TvTicker } from './TvTicker'
import { PODIUM_LABELS } from './podiumLabels'
import '../../styles/tv.css'

const VIEW_LABELS: Record<TvView, string> = {
  allround: 'Allround',
  best_single: 'Best Single',
  best_team: 'Best Team',
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

interface Rotation {
  active: TvSlide
  /** Increments on every rotation tick (restarts the slide timer and progress bar). */
  cycle: number
  /** With rotation off, the view to return to after a temporary Spotlight. */
  returnTo: TvView | null
}

export default function TvPage() {
  const { s, c, loaded, setPollOverride } = useData()
  useApplyTheme(s.settings.tvTheme)
  const reducedMotion = useReducedMotion()
  const tv = s.settings.tv
  const ceremony = s.settings.ceremony
  const published = s.tournament?.status === 'published'
  const podiumRunning = published && ceremony !== null

  // Faster polling while the podium runs.
  useEffect(() => {
    setPollOverride(podiumRunning ? 1500 : null)
    return () => setPollOverride(null)
  }, [podiumRunning, setPollOverride])

  const spotlight = useMemo(() => (tv.spotlight ? computeSpotlight(s, c) : null), [s, c, tv.spotlight])
  const latest = useMemo(() => spotlightRound(s, c.rankings), [s, c.rankings])
  const spotlightKey = latest ? `${latest.roundId}:${latest.lastConfirmedAt}` : ''
  const spotlightAvailable = tv.spotlight && spotlight !== null

  const [rotation, setRotation] = useState<Rotation>({ active: tv.views[0], cycle: 0, returnTo: null })

  // The slides in rotation (Spotlight only while rotating).
  const slides: TvSlide[] = useMemo(
    () => [...tv.views, ...(tv.rotate && spotlightAvailable ? (['spotlight'] as const) : [])],
    [tv.views, tv.rotate, spotlightAvailable],
  )
  // Derived active slide: a disabled view (or an unavailable Spotlight) falls back to the first slide.
  let active: TvSlide = rotation.active
  if (active === 'spotlight' ? !spotlightAvailable : !tv.views.includes(active)) active = slides[0] ?? 'allround'
  if (!tv.rotate && active !== 'spotlight' && !tv.views.includes(active)) active = tv.views[0]
  const duration = slideSeconds(tv, active)

  // Latest values for the timer callback, without restarting the timer.
  const latestRef = useRef({ slides, active, rotate: tv.rotate, spotlightAvailable, firstView: tv.views[0] })
  const pendingSpotlight = useRef(false)
  useEffect(() => {
    latestRef.current = { slides, active, rotate: tv.rotate, spotlightAvailable, firstView: tv.views[0] }
  })

  const tick = useCallback(() => {
    const cur = latestRef.current
    setRotation((r) => {
      if (!cur.rotate) {
        // Temporary Spotlight is over: return.
        return { active: r.returnTo ?? cur.firstView, cycle: r.cycle + 1, returnTo: null }
      }
      if (pendingSpotlight.current && cur.spotlightAvailable && cur.active !== 'spotlight') {
        pendingSpotlight.current = false
        return { active: 'spotlight', cycle: r.cycle + 1, returnTo: null }
      }
      const index = cur.slides.indexOf(cur.active)
      const next = cur.slides[(index + 1) % cur.slides.length] ?? cur.firstView
      if (next === 'spotlight') pendingSpotlight.current = false
      return { active: next, cycle: r.cycle + 1, returnTo: null }
    })
  }, [])

  // Rotation timer: depends only on the slide, its duration and the rotate flag.
  const timerActive = tv.rotate || active === 'spotlight'
  useEffect(() => {
    if (!timerActive || podiumRunning) return
    const timer = window.setTimeout(tick, duration * 1000)
    return () => window.clearTimeout(timer)
  }, [rotation.cycle, active, duration, timerActive, tick, podiumRunning])

  // A newer complete round (not on first load) → Spotlight on the next tick,
  // or immediately for one Spotlight interval when rotation is off.
  const seenSpotlight = useRef<string | null>(null)
  useEffect(() => {
    if (!loaded) return
    if (seenSpotlight.current === null) {
      seenSpotlight.current = spotlightKey
      return
    }
    if (spotlightKey === seenSpotlight.current) return
    seenSpotlight.current = spotlightKey
    if (!spotlightKey || !tv.spotlight) return
    if (tv.rotate) {
      pendingSpotlight.current = true
    } else {
      const from = latestRef.current.active
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to a newly completed round
      setRotation((r) => ({
        active: 'spotlight',
        cycle: r.cycle + 1,
        returnTo: from === 'spotlight' ? r.returnTo : (from as TvView),
      }))
    }
  }, [spotlightKey, loaded, tv.rotate, tv.spotlight])

  const host = typeof window !== 'undefined' ? window.location.host : ''
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  if (!loaded) {
    return <main className="tv-screen tv-waiting" />
  }

  if (!published) {
    return (
      <main className="tv-screen tv-waiting">
        <span aria-hidden="true" className="tv-bounce">
          🏆
        </span>
        <h1>The scoreboard appears as soon as the tournament is published.</h1>
      </main>
    )
  }

  const viewKey = `${active}:${rotation.cycle}`
  const boardView: TvView = active === 'spotlight' ? rotation.returnTo ?? tv.views[0] : active
  const rows =
    boardView === 'allround' ? s.standings.allround : boardView === 'best_single' ? s.standings.bestSingle : s.standings.bestTeam
  const title = podiumRunning && ceremony
    ? `🏆 Podium · ${PODIUM_LABELS[ceremony.view]}`
    : active === 'spotlight' && spotlight
      ? `Spotlight · Round ${spotlight.round.roundNumber}`
      : VIEW_LABELS[active as TvView]
  const pills: TvSlide[] = active === 'spotlight' && !slides.includes('spotlight') ? [...slides, 'spotlight'] : slides

  return (
    <main className="tv-screen">
      <header className="tv-header">
        <div className="tv-brand">
          <span className="tv-brand-icon">
            <Glyph iconKey={s.tournament?.iconKey} />
          </span>
          <span className="tv-brand-name">{s.tournament?.name}</span>
        </div>
        <div className="tv-title">
          <h1>{title}</h1>
          {!podiumRunning && (
            <>
              <div className="tv-pills">
                {pills.map((slide) => (
                  <span className={`tv-pill${slide === active ? ' active' : ''}`} key={slide}>
                    {slide === 'spotlight' ? 'Spotlight' : VIEW_LABELS[slide]}
                  </span>
                ))}
              </div>
              <div className="tv-progress">
                {timerActive ? (
                  <span className="tv-progress-fill" key={viewKey} style={{ animationDuration: `${duration}s` }} />
                ) : (
                  <span className="tv-progress-fill tv-progress-static" />
                )}
              </div>
            </>
          )}
        </div>
        <div className="tv-qr">
          <div className="tv-qr-code">
            <QRCodeSVG bgColor="#ffffff" fgColor="#000000" size={112} value={origin} />
          </div>
          <span>{host}</span>
        </div>
      </header>

      <section className="tv-main">
        {podiumRunning && ceremony ? (
          <TvPodium ceremony={ceremony} page={podiumPage(s, s.standings, ceremony.view)} />
        ) : (
          <>
            <div className={active === 'spotlight' ? 'tv-hidden' : 'tv-board'}>
              <TvBoard
                config={tv}
                rankingById={c.rankingById}
                reducedMotion={reducedMotion}
                rows={rows}
                s={s}
                view={boardView}
                viewKey={viewKey}
              />
            </div>
            {active === 'spotlight' && spotlight && (
              <TvSpotlight s={s} spotlight={spotlight} standings={s.standings} />
            )}
          </>
        )}
      </section>

      <footer className="tv-footer">
        <span>Data as of {new Date(s.serverTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
      </footer>
      {!podiumRunning && s.commentsEnabled && <TvTicker comments={s.comments} />}
    </main>
  )
}
