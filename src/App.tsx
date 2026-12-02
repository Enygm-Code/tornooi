import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  Award,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Flag,
  Gauge,
  Grid2X2,
  Info,
  LockKeyhole,
  LogOut,
  MessageCircle,
  Moon,
  Shield,
  Sparkles,
  Sun,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react'
import {
  BrowserRouter,
  Link,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from 'react'
import { api, ApiError } from './lib/api'
import type { AdminGameType, JokerAllocation, Player, PlayerAchievementsResponse, Round, ScoreEntryInput, SessionStatus, Standing, TournamentState } from './lib/types'
import type { AchievementKey } from './shared/achievements'
import { formatPoints, formatScore, getNextRound } from './shared/domainRules'
import { getIconGlyph } from './shared/iconCatalog'
import TimerPage, { type TimerMode } from './components/TimerPage'
import './App.css'

const SessionContext = createContext<{
  session: SessionStatus
  setSession: (value: SessionStatus) => void
} | null>(null)

const LanguageContext = createContext<'en' | 'nl'>('en')

const StateContext = createContext<{
  state: TournamentState | null
  reload: () => Promise<void>
  connectionIssue: boolean
} | null>(null)

const PLAYER_NAV = [
  { to: '/', label: 'Rounds', icon: Grid2X2, end: true },
  { to: '/standings', label: 'Standings', icon: ChartNoAxesCombined },
  { to: '/overview', label: 'Overview', icon: Activity },
  { to: '/jokers', label: 'Jokers', icon: Sparkles },
  { to: '/timer', label: 'Timer', icon: Gauge },
  { to: '/comments', label: 'Comments', icon: MessageCircle },
  { to: '/profile', label: 'Profile', icon: Users },
  { to: '/achievements', label: 'Achievements', icon: Award },
]

const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', icon: Gauge, end: true },
  { to: '/admin/tournament', label: 'Tournament', icon: Trophy },
  { to: '/admin/game-types', label: 'Game Types', icon: Activity },
  { to: '/admin/jokers', label: 'Jokers', icon: Sparkles },
  { to: '/admin/reports', label: 'Reports', icon: ChartNoAxesCombined },
  { to: '/admin/achievements', label: 'Achievements', icon: Award },
  { to: '/admin/podium', label: 'Podium', icon: Flag },
  { to: '/admin/settings', label: 'Settings', icon: Shield },
  { to: '/admin/tables', label: 'Tables', icon: Grid2X2 },
]

function useSession() {
  const value = useContext(SessionContext)
  if (!value) throw new Error('Session context is unavailable')
  return value
}

function useTournamentState() {
  const value = useContext(StateContext)
  if (!value) throw new Error('Tournament state is unavailable')
  return value
}

function StateProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<TournamentState | null>(null)
  const [connectionIssue, setConnectionIssue] = useState(false)
  const location = useLocation()
  const pollingInterval = location.pathname.startsWith('/admin')
    ? 15_000
    : location.pathname === '/tv'
      ? 8_000
      : 10_000

  const reload = useCallback(async () => {
    try {
      setState(await api.state())
      setConnectionIssue(false)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return
      setConnectionIssue(true)
    }
  }, [])

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void reload(), 0)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, pollingInterval)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(initialLoad)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [pollingInterval, reload])

  return (
    <StateContext.Provider value={{ state, reload, connectionIssue }}>
      {children}
    </StateContext.Provider>
  )
}

function AuthRoot() {
  const [session, setSession] = useState<SessionStatus>({
    eventAuthenticated: false,
    adminAuthenticated: false,
  })
  const [checking, setChecking] = useState(true)
  const [startupError, setStartupError] = useState('')

  const checkSession = useCallback(async () => {
    try {
      setSession(await api.session())
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setSession({ eventAuthenticated: false, adminAuthenticated: false })
      } else {
        setStartupError('The tournament service could not be reached. Check the connection and retry.')
      }
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    const initialCheck = window.setTimeout(() => void checkSession(), 0)
    const onExpired = () => {
      setSession({ eventAuthenticated: false, adminAuthenticated: false })
    }
    window.addEventListener('tornooi:session-expired', onExpired)
    return () => {
      window.clearTimeout(initialCheck)
      window.removeEventListener('tornooi:session-expired', onExpired)
    }
  }, [checkSession])

  if (checking) return <LoadingScreen />
  if (!session.eventAuthenticated) {
    return (
      <EventGate
        startupError={startupError}
        onRetry={() => {
          setChecking(true)
          setStartupError('')
          void checkSession()
        }}
        onAuthenticated={setSession}
      />
    )
  }

  return (
    <SessionContext.Provider value={{ session, setSession }}>
      <StateProvider>
        <Routes>
          <Route element={<PlayerShell />}>
            <Route index element={<PlayerHome />} />
            <Route path="rounds" element={<PlayerHome />} />
            <Route path="rounds/:roundId" element={<RoundPage />} />
            <Route path="rounds/:roundId/score/:groupId" element={<ScorePage />} />
            <Route path="standings" element={<StandingsPage />} />
            <Route path="overview" element={<OverviewPage />} />
            <Route path="jokers" element={<JokersPage />} />
            <Route path="timer" element={<TimerHub />} />
            <Route path="comments" element={<CommentsPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="achievements" element={<AchievementsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
          <Route
            path="/admin"
            element={
              session.adminAuthenticated ? (
                <AdminShell />
              ) : (
                <AdminLogin onAuthenticated={setSession} />
              )
            }
          >
            <Route index element={<AdminDashboard />} />
            <Route path="tournament/*" element={<AdminTournament />} />
            <Route path="*" element={<AdminCatchAll />} />
          </Route>
          <Route path="/tv" element={<TvPage />} />
        </Routes>
      </StateProvider>
    </SessionContext.Provider>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthRoot />
    </BrowserRouter>
  )
}

function LoadingScreen() {
  return (
    <main className="loading-screen">
      <span className="loading-mark">🕹️</span>
      <span>Connecting to the tournament…</span>
    </main>
  )
}

function EventGate({
  startupError,
  onRetry,
  onAuthenticated,
}: {
  startupError: string
  onRetry: () => void
  onAuthenticated: (status: SessionStatus) => void
}) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      onAuthenticated(await api.eventLogin(password))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not unlock this device.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="gate-screen">
      <form className="gate-card" onSubmit={submit}>
        <div className="gate-emblem"><Trophy size={29} /></div>
        <p className="eyebrow">THE ZONE · PINBALL TOURNAMENT</p>
        <h1>The Zone Pinball Tournament</h1>
        <p className="muted gate-copy">Enter the event password to join the tournament.</p>
        <label className="field-label" htmlFor="event-password">Event password</label>
        <input
          autoComplete="current-password"
          id="event-password"
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
        {(error || startupError) && <p className="form-error" role="alert">{error || startupError}</p>}
        <button className="button button-primary button-wide" disabled={busy} type="submit">
          <LockKeyhole size={17} /> {busy ? 'Unlocking…' : 'Enter tournament'}
        </button>
        <p className="gate-hint">
          Ask the organiser for the event password. This device stays unlocked for 7 days.
        </p>
        {startupError && (
          <button className="text-button" onClick={onRetry} type="button">Retry connection</button>
        )}
      </form>
    </main>
  )
}

function AdminLogin({ onAuthenticated }: { onAuthenticated: (status: SessionStatus) => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      onAuthenticated(await api.adminLogin(password))
      navigate('/admin', { replace: true })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="gate-screen">
      <form className="gate-card" onSubmit={submit}>
        <div className="gate-emblem"><Shield size={29} /></div>
        <p className="eyebrow">ORGANISER ACCESS</p>
        <h1>Admin sign in</h1>
        <label className="field-label" htmlFor="admin-password">Admin password</label>
        <input
          autoComplete="current-password"
          id="admin-password"
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-primary button-wide" disabled={busy} type="submit">
          <LockKeyhole size={17} /> {busy ? 'Signing in…' : 'Log in'}
        </button>
        <Link className="back-link" to="/">← Back to the player view</Link>
      </form>
    </main>
  )
}

function PlayerShell() {
  const { state, connectionIssue } = useTournamentState()
  const tournament = state?.tournament
  const [playerId, setPlayerId] = useDevicePlayer(tournament?.id)
  const [language, setLanguage] = useStoredValue('tz-language', 'en')
  const [theme, setTheme] = useStoredValue('tz-theme', 'the_zone')
  const [identityActionError, setIdentityActionError] = useState('')
  const player = state?.players.find((person) => person.id === playerId)
  const recordPlayerAction = useCallback((id: number, action: 'claimed' | 'theme') => {
    void api.recordPlayerAction(id, action)
      .then(() => setIdentityActionError(''))
      .catch((reason: unknown) => {
        setIdentityActionError(reason instanceof Error ? reason.message : 'Could not record this achievement action.')
      })
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => {
    document.documentElement.lang = language
  }, [language])
  useEffect(() => {
    if (playerId !== null && tournament?.status === 'published') {
      recordPlayerAction(playerId, 'claimed')
    }
  }, [playerId, recordPlayerAction, tournament?.status])

  return (
    <LanguageContext.Provider value={language === 'nl' ? 'nl' : 'en'}>
    <div className="app-shell">
      <header className="site-header">
        <Link aria-label="Tournament home" className="brand" to="/">
          <span className="brand-icon">{iconGlyph(tournament?.iconKey ?? 'pinball')}</span>
          <span className="brand-name">{tournament?.name ?? 'The Zone Pinball Tournament'}</span>
        </Link>
        <Link className="admin-shortcut" to="/admin">Admin <ArrowRight size={14} /></Link>
        <div className="header-controls">
          <IdentitySelect
            player={player}
            players={state?.players ?? []}
            onChange={setPlayerId}
          />
          <label className="select-wrap compact-select" title="Language">
            <span className="sr-only">Language</span>
            <select onChange={(event) => setLanguage(event.target.value)} value={language}>
              <option value="en">EN</option>
              <option value="nl">NL</option>
            </select>
            <ChevronDown size={13} />
          </label>
          <label className="select-wrap theme-select" title="Theme">
            {theme === 'white' || theme === 'spring' || theme === 'summer' ? <Sun size={15} /> : <Moon size={15} />}
            <span className="sr-only">Theme</span>
            <select onChange={(event) => {
              const nextTheme = event.target.value
              setTheme(nextTheme)
              if (player && tournament?.status === 'published') recordPlayerAction(player.id, 'theme')
            }} value={theme}>
              {THEMES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
            <ChevronDown size={13} />
          </label>
        </div>
      </header>
      {identityActionError && <p className="form-error player-action-error" role="alert">{identityActionError}</p>}
      <ThemeDecorations theme={theme} />
      {connectionIssue && (
        <div className="connection-banner" role="status">
          <Activity size={15} /> Connection problem — retrying…
        </div>
      )}
      <nav aria-label="Player navigation" className="player-nav">
        {PLAYER_NAV.map((item) => (
          <NavLink
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            end={item.end}
            key={item.to}
            to={item.to}
          >
            <item.icon size={16} strokeWidth={2} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
      <main className="main-content"><Outlet /></main>
      <footer className="site-footer">
        <span>THE ZONE <i>×</i> LIVE TOURNAMENT</span>
        <span>Scores update automatically</span>
      </footer>
    </div>
    </LanguageContext.Provider>
  )
}

function AdminShell() {
  const { state, connectionIssue } = useTournamentState()
  const { setSession } = useSession()
  const location = useLocation()
  const navigate = useNavigate()
  const [logoutError, setLogoutError] = useState('')
  const tournament = state?.tournament

  async function logout() {
    setLogoutError('')
    try {
      setSession(await api.logoutAdmin())
      navigate('/', { replace: true })
    } catch (reason) {
      setLogoutError(reason instanceof Error ? reason.message : 'Could not log out.')
    }
  }

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <Link className="admin-brand" to="/admin">
          <span className="brand-icon">🕹️</span>
          <span><b>THE ZONE</b><small>TOURNAMENT CONTROL</small></span>
        </Link>
        <nav aria-label="Admin navigation" className="admin-nav">
          <p className="nav-caption">MANAGE</p>
          {ADMIN_NAV.map((item) => (
            <NavLink
              className={({ isActive }) => `admin-nav-link${isActive ? ' active' : ''}`}
              end={item.end}
              key={item.to}
              to={item.to}
            >
              <item.icon size={17} />
              {item.label}
            </NavLink>
          ))}
          <p className="nav-caption nav-caption-spaced">VIEWS</p>
          <Link className="admin-nav-link" to="/" target="_blank"><Users size={17} /> Player view ↗</Link>
          <Link className="admin-nav-link" to="/tv" target="_blank"><Activity size={17} /> TV scoreboard ↗</Link>
        </nav>
        <button className="admin-logout" onClick={() => void logout()} type="button">
          <LogOut size={17} /> Log out
        </button>
      </aside>
      <section className="admin-main">
        <header className="admin-topbar">
          <div className="admin-breadcrumb">
            <span>Workspace</span><ChevronRight size={14} />
            <b>{adminTitle(location.pathname)}</b>
          </div>
          <div className="admin-top-controls">
            {logoutError && <span className="form-error" role="alert">{logoutError}</span>}
            {connectionIssue && <span className="connection-small"><Activity size={14} /> Reconnecting</span>}
            <span className={`status-pill ${tournament?.status === 'published' ? 'published' : 'draft'}`}>
              <i /> {tournament?.status === 'published' ? 'Published' : 'Draft'}
            </span>
          </div>
        </header>
        <main className="admin-content"><Outlet /></main>
      </section>
    </div>
  )
}

function IdentitySelect({
  player,
  players,
  onChange,
}: {
  player: Player | undefined
  players: Player[]
  onChange: (id: number | null) => void
}) {
  return (
    <label className={`identity-select${player ? ' selected' : ''}`}>
      <span className="identity-glyph">{player ? iconGlyph(player.iconKey ?? 'person') : '👤'}</span>
      <select
        aria-label="Who are you?"
        onChange={(event) => onChange(event.target.value ? Number(event.target.value) : null)}
        value={player?.id ?? ''}
      >
        <option value="">Who are you?</option>
        {players.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select>
      <ChevronDown size={13} />
    </label>
  )
}

function useDevicePlayer(tournamentId: number | undefined): [number | null, (id: number | null) => void] {
  const storageKey = `tz-player-${tournamentId ?? 'none'}`
  const playerId = useSyncExternalStore(
    subscribeToIdentity,
    () => readPlayerId(storageKey),
    () => null,
  )

  const update = useCallback((id: number | null) => {
    if (id === null) window.localStorage.removeItem(storageKey)
    else window.localStorage.setItem(storageKey, String(id))
    window.dispatchEvent(new CustomEvent('tornooi:identity-changed'))
  }, [storageKey])

  return [playerId, update]
}

function useStoredValue(key: string, initialValue: string): [string, (value: string) => void] {
  const [value, setValue] = useState(() => window.localStorage.getItem(key) ?? initialValue)
  const update = (next: string) => {
    window.localStorage.setItem(key, next)
    setValue(next)
  }
  return [value, update]
}

const THEMES: [string, string][] = [
  ['the_zone', 'The Zone'],
  ['white', 'White'],
  ['black', 'Black'],
  ['retro_arcade', 'Retro Arcade'],
  ['spring', 'Spring'],
  ['summer', 'Summer'],
  ['autumn', 'Autumn'],
  ['winter', 'Winter'],
  ['valentine', 'Valentine'],
  ['halloween', 'Halloween'],
  ['christmas', 'Christmas'],
  ['easter', 'Easter'],
]

function iconGlyph(key: string) {
  return getIconGlyph(key)
}

function ThemeDecorations({ theme }: { theme: string }) {
  const decorations: Record<string, string[]> = {
    the_zone: ['🎱', '💫', '🟣', '✨'],
    retro_arcade: ['🕹️', '👾', '⭐', '🎮'],
    spring: ['🌸', '🌷', '🌼', '🌿'],
    summer: ['☀️', '🌞', '✨', '🌻'],
    autumn: ['🍂', '🍁', '🌰', '🍃'],
    winter: ['❄️', '☃️', '🧣', '✨'],
    valentine: ['🌹', '💗', '💌', '💕'],
    easter: ['🥚', '🐰', '🌷', '🐇'],
    halloween: ['👻', '🎃', '🦇', '🕸️'],
    christmas: ['🎄', '🎅', '❄️', '🎁'],
  }
  const items = decorations[theme]
  if (!items) return null
  return (
    <div aria-hidden="true" className={`theme-decorations theme-${theme}`}>
      {items.map((item, index) => <span className={`decoration decoration-${index + 1}`} key={`${theme}-${item}`}>{item}</span>)}
    </div>
  )
}

function PlayerHome() {
  const { state } = useTournamentState()
  const rounds = state?.rounds ?? []
  const tournament = state?.tournament

  if (!tournament || tournament.status !== 'published') {
    return (
      <PageHeading eyebrow="TOURNAMENT" title="Rounds">
        <EmptyState
          icon={Trophy}
          title="There is no published tournament yet."
          description="Check back soon!"
        />
      </PageHeading>
    )
  }

  return (
    <PageHeading eyebrow="LIVE TOURNAMENT" title="Rounds">
      <div className="home-hero">
        <div className="hero-glow" />
        <div className="hero-copy">
          <span className="live-tag"><i /> TOURNAMENT LIVE</span>
          <h2>Every ball counts.</h2>
          <p>Pick your next table, keep an eye on the standings, and make your move.</p>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="hero-orb orb-one">🟠</span><span className="hero-orb orb-two">🟣</span>
          <span className="hero-flipper">⌁</span>
          <span className="hero-ball">●</span>
          <span className="hero-art-label">PLAY<br />TO WIN</span>
        </div>
        <div className="hero-stats">
          <MiniStat label="PLAYERS" value={state?.players.length ?? 0} />
          <MiniStat label="TEAMS" value={state?.teams.filter((team) => !team.isDummy).length ?? 0} />
          <MiniStat label="GROUPS" value={state?.groups.length ?? 0} />
          <MiniStat label="ROUNDS" value={rounds.length} />
        </div>
      </div>
      <NextForYou />
      <div className="section-heading">
        <div><p className="eyebrow">UP NEXT</p><h2>Round schedule</h2></div>
        <span className="count-chip">{rounds.length} rounds</span>
      </div>
      {rounds.length ? (
        <div className="round-grid">
          {rounds.map((round) => <RoundCard key={round.id} round={round} />)}
        </div>
      ) : (
        <EmptyState icon={Grid2X2} title="Rounds will appear here" description="The organiser has not added any rounds yet." />
      )}
    </PageHeading>
  )
}

function TimerHub() {
  const language = useContext(LanguageContext)
  const [mode, setMode] = useState<TimerMode>('switch')
  const [minutes, setMinutes] = useState(5)
  const [seconds, setSeconds] = useState(0)
  const labels = language === 'nl'
    ? { switch: 'Schakeltimer', countdown: 'Aftellen', stopwatch: 'Stopwatch', duration: 'Duur (minuten en seconden)' }
    : { switch: 'Switch timer', countdown: 'Countdown', stopwatch: 'Stopwatch', duration: 'Duration (minutes and seconds)' }

  return (
    <div className="timer-hub">
      <div className="timer-mode-select" role="group" aria-label={language === 'nl' ? 'Timermodus' : 'Timer mode'}>
        {(['switch', 'countdown', 'stopwatch'] as const).map((timerMode) => (
          <button
            aria-pressed={mode === timerMode}
            className={`timer-mode-button${mode === timerMode ? ' active' : ''}`}
            key={timerMode}
            onClick={() => setMode(timerMode)}
            type="button"
          >
            {labels[timerMode]}
          </button>
        ))}
      </div>
      {mode === 'countdown' && (
        <div className="timer-duration">
          <span>{labels.duration}</span>
          <label>
            <input
              aria-label={language === 'nl' ? 'Minuten' : 'Minutes'}
              max="5999"
              min="0"
              onChange={(event) => setMinutes(Math.max(0, Number(event.target.value) || 0))}
              type="number"
              value={minutes}
            />
            <span>{language === 'nl' ? 'min' : 'min'}</span>
          </label>
          <label>
            <input
              aria-label={language === 'nl' ? 'Seconden' : 'Seconds'}
              max="59"
              min="0"
              onChange={(event) => setSeconds(Math.min(59, Math.max(0, Number(event.target.value) || 0)))}
              type="number"
              value={seconds}
            />
            <span>{language === 'nl' ? 'sec' : 'sec'}</span>
          </label>
        </div>
      )}
      <TimerPage
        key={`${mode}:${minutes}:${seconds}`}
        initialSeconds={mode === 'countdown' ? minutes * 60 + seconds : 0}
        language={language}
        mode={mode}
      />
    </div>
  )
}

function NextForYou() {
  const { state } = useTournamentState()
  const tournament = state?.tournament
  const { player } = useIdentity(state?.players ?? [], tournament?.id)
  if (!tournament || tournament.status !== 'published') return null
  if (!player) {
    return (
      <section className="next-card">
        <div className="next-icon"><Users size={20} /></div>
        <div className="next-content"><span className="eyebrow">NEXT FOR YOU</span><h3>Who are you?</h3><p>Pick your name once to see your group and next available round.</p></div>
        <span className="muted next-prompt">Choose your name in the header ↑</span>
      </section>
    )
  }

  const team = state.teams.find((item) => item.members.some((member) => member.id === player.id))
  const group = state.groups.find((item) => item.teams.some((itemTeam) => itemTeam.id === team?.id))
  if (!group) {
    return (
      <section className="next-card">
        <div className="next-icon"><Users size={20} /></div>
        <div className="next-content"><span className="eyebrow">NEXT FOR YOU</span><h3>You’re not in a group yet</h3><p>Ask the organiser to assign your team to a group.</p></div>
      </section>
    )
  }

  const next = getNextRound(
    group.id,
    state.groups.map(({ id, sortOrder }) => ({ id, sortOrder })),
    state.rounds.map(({ id, roundNumber, status }) => ({ id, roundNumber, cancelled: status === 'cancelled' })),
    state.rounds.flatMap((round) => round.groups.map((groupRound) => ({
      groupId: groupRound.groupId,
      roundId: round.id,
      status: groupRound.status,
    }))),
  )
  const nextRound = next.status === 'playing' || next.status === 'round' ? next.round : null
  const nextTable = nextRound ? state.rounds.find((round) => round.id === nextRound.id)?.tableName : null

  return (
    <section className="next-card">
      <div className="next-icon"><ArrowDownRight size={20} /></div>
      <div className="next-content">
        <span className="eyebrow">NEXT FOR YOU</span>
        <h3>{next.status === 'playing' ? `You’re playing Round ${next.round.roundNumber}` : next.status === 'round' ? 'Play next' : next.status === 'wait' ? 'All machines are busy…' : next.status === 'done' ? 'You’ve played all rounds 🎉' : 'No rounds are available yet'}</h3>
        {nextRound ? <p>{group.name} · Round {nextRound.roundNumber}: {state.rounds.find((round) => round.id === nextRound.id)?.gameTypeName} · {nextTable}</p> : <p>{next.status === 'wait' ? 'This card updates as soon as a Table is free.' : `Your group: ${group.name}`}</p>}
      </div>
      {nextRound && <Link className="button button-secondary" to={`/rounds/${nextRound.id}`}>{next.status === 'playing' ? 'Open round' : 'Go to round'} <ArrowRight size={15} /></Link>}
    </section>
  )
}

function RoundCard({ round }: { round: Round }) {
  const done = round.groups.length > 0 && round.groups.every((group) => group.status === 'confirmed')
  const confirmed = round.groups.filter((group) => group.status === 'confirmed').length
  const status = round.status === 'cancelled'
    ? 'Cancelled'
    : done
      ? 'Completed'
      : confirmed > 0
        ? `In progress · ${confirmed}/${round.groups.length} groups`
        : 'Not started'

  return (
    <article className={`round-card${round.status === 'cancelled' ? ' cancelled' : ''}${done ? ' completed' : ''}`}>
      <div className="round-topline">
        <span className="round-number">ROUND <b>{String(round.roundNumber).padStart(2, '0')}</b></span>
        <span className={`round-status ${done ? 'done' : ''}`}>{status}</span>
      </div>
      <h3>{round.gameTypeName}</h3>
      <div className="round-table"><span>⟡</span> {round.tableName}</div>
      <div className="round-meta">
        <span>{round.playType === 'duo' ? 'Duo' : 'Single'} · {round.tableGameSetup.replaceAll('_', '-').replace('one-player', '1P').replace('two-player', '2P').replace('four-player', '4P')}</span>
        <span>{round.targetScore ? `Target ${formatScore(round.targetScore)}` : round.measurement === 'time' ? 'Timed challenge' : 'Open score'}</span>
      </div>
      <div className="round-actions">
        <Link className="button button-secondary button-small" to={`/rounds/${round.id}`}>View details <ArrowRight size={14} /></Link>
        <button aria-label={`Information for round ${round.roundNumber}`} className="icon-button" title="Round information" type="button"><Info size={16} /></button>
      </div>
    </article>
  )
}

function RoundPage() {
  const { state } = useTournamentState()
  const location = useLocation()
  const roundId = Number(location.pathname.split('/')[2])
  const round = state?.rounds.find((item) => item.id === roundId)
  if (!round) return <NotFoundPage />

  return (
    <PageHeading eyebrow={`ROUND ${round.roundNumber}`} title={round.gameTypeName}>
      <section className="detail-card">
        <div className="detail-top"><span className="eyebrow">TABLE</span><span className="round-status">{round.status}</span></div>
        <h2>{round.tableName}</h2>
        <p className="muted">{round.playType === 'duo' ? 'Duo' : 'Single'} · {round.tableGameSetup.replaceAll('_', ' ')} · {round.measurement}</p>
        {round.targetScore && <p className="target-callout">Target score <strong>{formatScore(round.targetScore)}</strong></p>}
        {round.notes && <p>{round.notes}</p>}
      </section>
      <div className="section-heading"><div><p className="eyebrow">GROUPS</p><h2>Round progress</h2></div></div>
      <div className="group-grid">
        {round.groups.map((group) => (
          <section className="group-card" key={group.groupId}>
            <div className="group-title"><h3>{group.groupName}</h3><span className="round-status">{group.status.replaceAll('_', ' ')}</span></div>
            <p className="muted">{group.enteredCount} of {group.participantCount} results entered</p>
            <Link className="button button-primary button-small" to={`/rounds/${round.id}/score/${group.groupId}`}>Enter scores <ArrowRight size={14} /></Link>
          </section>
        ))}
      </div>
    </PageHeading>
  )
}

function ScorePage() {
  const { state, reload } = useTournamentState()
  const { session } = useSession()
  const location = useLocation()
  const parts = location.pathname.split('/')
  const round = state?.rounds.find((item) => item.id === Number(parts[2]))
  const group = round?.groups.find((item) => item.groupId === Number(parts[4]))
  if (!round || !group) return <NotFoundPage />

  const groupData = state?.groups.find((item) => item.id === group.groupId)
  const participants = round.playType === 'duo'
    ? (groupData?.teams ?? [])
      .filter((team) => !team.isDummy && team.members.length === 2)
      .map((team) => ({ id: team.id, name: team.name, detail: team.members.map((member) => member.name).join(' + ') }))
    : (groupData?.teams ?? [])
      .filter((team) => !team.isDummy)
      .flatMap((team) => team.members.map((member) => ({ id: member.id, name: member.name, detail: team.name })))
  const participantKey = participants.map((participant) => participant.id).join(',')

  return (
    <PageHeading eyebrow={`ROUND ${round.roundNumber} · ${group.groupName}`} title="Score entry">
      <ScoreEntryForm
        key={`${round.id}:${group.groupId}:${participantKey}`}
        groupId={group.groupId}
        participantKey={participantKey}
        participants={participants}
        playType={round.playType}
        round={round}
        session={session}
        status={group.status}
        reload={reload}
      />
    </PageHeading>
  )
}

type ScoreParticipant = { id: number; name: string; detail: string }
type ScoreDraftFields = { score: string; time: string; isFailure: boolean; notes: string }

function ScoreEntryForm({
  groupId,
  participantKey,
  participants,
  playType,
  round,
  session,
  status: initialStatus,
  reload,
}: {
  groupId: number
  participantKey: string
  participants: ScoreParticipant[]
  playType: 'single' | 'duo'
  round: Round
  session: SessionStatus
  status: Round['groups'][number]['status']
  reload: () => Promise<void>
}) {
  const [drafts, setDrafts] = useState<Record<number, ScoreDraftFields>>({})
  const [status, setStatus] = useState(initialStatus)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [correctionReason, setCorrectionReason] = useState('')

  useEffect(() => {
    let active = true
    void api.getScores(round.id, groupId).then((response) => {
      if (!active) return
      const next: Record<number, ScoreDraftFields> = {}
      const participantIds = participantKey ? participantKey.split(',').map(Number) : []
      for (const participantId of participantIds) {
        const result = response.results.find((item) =>
          playType === 'single' ? item.playerId === participantId : item.teamId === participantId,
        )
        next[participantId] = {
          score: result?.rawScore === null || result?.rawScore === undefined ? '' : String(result.rawScore),
          time: result?.rawTimeMs === null || result?.rawTimeMs === undefined ? '' : (result.rawTimeMs / 1000).toFixed(2),
          isFailure: result?.isFailure ?? false,
          notes: result?.notes ?? '',
        }
      }
      setDrafts(next)
      setStatus(response.status)
      setError('')
      setLoadFailed(false)
    }).catch((reason: unknown) => {
      if (active) {
        setLoadFailed(true)
        setError(reason instanceof Error ? reason.message : 'Could not load scores.')
      }
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [groupId, participantKey, playType, round.id])

  function updateDraft(participantId: number, patch: Partial<ScoreDraftFields>) {
    setDrafts((current) => ({
      ...current,
      [participantId]: {
        ...(current[participantId] ?? { score: '', time: '', isFailure: false, notes: '' }),
        ...patch,
      },
    }))
  }

  function resultEntries(): ScoreEntryInput[] | null {
    const entries: ScoreEntryInput[] = []
    for (const participant of participants) {
      const draft = drafts[participant.id] ?? { score: '', time: '', isFailure: false, notes: '' }
      const rawScore = round.measurement === 'score' && draft.score.trim() ? Number(draft.score) : null
      const rawTimeMs = round.measurement === 'time' && draft.time.trim() && !draft.isFailure
        ? Number(draft.time) * 1000
        : null
      if (
        rawScore !== null && (!Number.isSafeInteger(rawScore) || rawScore < 0) ||
        rawTimeMs !== null && (!Number.isSafeInteger(rawTimeMs) || rawTimeMs < 0)
      ) {
        setError('Scores must be whole non-negative values; time is entered in seconds to two decimals.')
        return null
      }
      if (rawScore === null && rawTimeMs === null && !draft.isFailure && !draft.notes.trim()) continue
      entries.push({
        playerId: playType === 'single' ? participant.id : null,
        teamId: playType === 'duo' ? participant.id : null,
        rawScore,
        rawTimeMs,
        isFailure: draft.isFailure,
        notes: draft.notes.trim() || null,
      })
    }
    return entries
  }

  async function saveDraft() {
    const results = resultEntries()
    if (!results) return
    if (results.length === 0) {
      if (status === 'not_started' && participants.every((participant) => {
        const draft = drafts[participant.id]
        return !draft?.score && !draft?.time && !draft?.isFailure && !draft?.notes
      })) {
        setError('Enter a score, time, or note before saving a draft.')
        return
      }
      if (!window.confirm('Clear every draft result for this group?')) return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await api.saveScores(round.id, groupId, results)
      setStatus(response.status)
      await reload()
      setNotice('Draft saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this draft.')
    } finally {
      setBusy(false)
    }
  }

  async function confirmGroup() {
    if (!window.confirm('Confirm these results? Confirmed scores can only be changed by an organiser.')) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.confirmScores(round.id, groupId)
      setStatus('confirmed')
      await reload()
      setNotice('Results confirmed.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not confirm these results.')
    } finally {
      setBusy(false)
    }
  }

  async function correctGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const results = resultEntries()
    if (!results) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.correctScores(round.id, groupId, correctionReason.trim(), results)
      await reload()
      setCorrectionReason('')
      setNotice('Score correction saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not correct these results.')
    } finally {
      setBusy(false)
    }
  }

  const cancelled = round.status === 'cancelled' || status === 'cancelled'
  const confirmed = status === 'confirmed'
  const adminCorrection = confirmed && session.adminAuthenticated
  const editable = !cancelled && (!confirmed || session.adminAuthenticated)
  const locked = !editable || loading || loadFailed || busy

  return (
    <section className="detail-card score-form-card">
      <div className="detail-top">
        <span className="eyebrow">{round.gameTypeName} · {round.tableName}</span>
        <span className={`round-status${confirmed ? ' done' : ''}`}>{status.replaceAll('_', ' ')}</span>
      </div>
      <p className="muted">
        {round.measurement === 'time' ? 'Enter time in seconds. Mark a failed attempt as N/A.' : 'Enter a whole-number score.'}
        {' '}Save a draft before confirming the group.
      </p>
      {loading ? <p className="muted">Loading score sheet…</p> : participants.length === 0 ? (
        <EmptyState icon={Users} title="No valid participants" description="Ask the organiser to check the teams assigned to this group." />
      ) : (
        <div className="score-sheet">
          {participants.map((participant) => {
            const draft = drafts[participant.id] ?? { score: '', time: '', isFailure: false, notes: '' }
            return (
              <div className="score-sheet-row" key={participant.id}>
                <div className="score-participant"><b>{participant.name}</b><span>{participant.detail}</span></div>
                {round.measurement === 'score' ? (
                  <label className="score-input-label">
                    <span>Score</span>
                    <input
                      disabled={locked}
                      inputMode="numeric"
                      min="0"
                      onChange={(event) => updateDraft(participant.id, { score: event.target.value })}
                      step="1"
                      type="number"
                      value={draft.score}
                    />
                  </label>
                ) : (
                  <label className="score-input-label">
                    <span>Time (seconds)</span>
                    <input
                      disabled={locked || draft.isFailure}
                      inputMode="decimal"
                      min="0"
                      onChange={(event) => updateDraft(participant.id, { time: event.target.value })}
                      step="0.01"
                      type="number"
                      value={draft.time}
                    />
                  </label>
                )}
                {round.measurement === 'time' && (
                  <label className="failure-toggle">
                    <input
                      checked={draft.isFailure}
                      disabled={locked}
                      onChange={(event) => updateDraft(participant.id, { isFailure: event.target.checked, time: '' })}
                      type="checkbox"
                    />
                    N/A
                  </label>
                )}
                <label className="score-notes-label">
                  <span>Note</span>
                  <input
                    disabled={locked}
                    maxLength={500}
                    onChange={(event) => updateDraft(participant.id, { notes: event.target.value })}
                    value={draft.notes}
                  />
                </label>
              </div>
            )
          })}
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="success-message" role="status">{notice}</p>}
      {editable && !loading && !loadFailed && participants.length > 0 && (
        <div className="score-form-actions">
          {!confirmed && <button className="button button-secondary" disabled={busy} onClick={() => void saveDraft()} type="button">Save draft</button>}
          {!confirmed && (
            <button className="button button-primary" disabled={busy} onClick={() => void confirmGroup()} type="button">
              Confirm results
            </button>
          )}
        </div>
      )}
      {adminCorrection && (
        <form className="correction-form" onSubmit={(event) => void correctGroup(event)}>
          <label className="field-label" htmlFor="correction-reason">Correction reason</label>
          <input
            id="correction-reason"
            maxLength={500}
            onChange={(event) => setCorrectionReason(event.target.value)}
            required
            value={correctionReason}
          />
          <button className="button button-primary" disabled={busy || !correctionReason.trim()} type="submit">Save correction</button>
        </form>
      )}
      {confirmed && !session.adminAuthenticated && <p className="muted">These results are confirmed. Contact an organiser to request a correction.</p>}
    </section>
  )
}

function StandingsPage() {
  const { state } = useTournamentState()
  const [tab, setTab] = useState<'allround' | 'bestSingle' | 'bestTeam'>('allround')
  const rows = state?.standings?.[tab] ?? []
  const title = tab === 'allround' ? 'Allround' : tab === 'bestSingle' ? 'Best Single' : 'Best Team'

  return (
    <PageHeading eyebrow="LEADERBOARD" title="Standings">
      <div className="tabs" role="tablist" aria-label="Standings">
        {([
          ['allround', 'Allround'],
          ['bestSingle', 'Best Single'],
          ['bestTeam', 'Best Team'],
        ] as const).map(([key, label]) => (
          <button aria-selected={tab === key} className={`tab${tab === key ? ' active' : ''}`} key={key} onClick={() => setTab(key)} role="tab" type="button">{label}</button>
        ))}
      </div>
      <section className="table-card">
        <div className="table-heading"><div><span className="eyebrow">CURRENT TOURNAMENT</span><h2>{title}</h2></div><span className="legend"><span>◉</span> Joker points are circled</span></div>
        {rows.length ? (
          <div className="responsive-table">
            <table><thead><tr><th>RANK</th><th>PLAYER / TEAM</th><th>POINTS</th><th>JOKERS</th></tr></thead>
              <tbody>{rows.map((row) => <StandingRow key={row.id} row={row} />)}</tbody>
            </table>
          </div>
        ) : <EmptyState icon={ChartNoAxesCombined} title="Standings will appear here" description="Confirmed results are included automatically." />}
      </section>
    </PageHeading>
  )
}

function StandingRow({ row }: { row: Standing }) {
  return (
    <tr className={row.isDummy ? 'dummy-row' : ''}>
      <td><span className={`rank-badge rank-${row.rank ?? 0}`}>{row.rank ?? '—'}</span></td>
      <td><span className="table-player">{iconGlyph(row.iconKey ?? 'person')} {row.name}{row.isDummy && <small>not ranked</small>}</span></td>
      <td><strong className="points-value">{formatPoints(row.points)}</strong></td>
      <td>—</td>
    </tr>
  )
}

function OverviewPage() {
  const { state } = useTournamentState()
  return (
    <PageHeading eyebrow="TOURNAMENT PROGRESS" title="Overview">
      <div className="overview-stats">
        <MiniStat label="PLAYERS" value={state?.players.length ?? 0} />
        <MiniStat label="TEAMS" value={state?.teams.length ?? 0} />
        <MiniStat label="GROUPS" value={state?.groups.length ?? 0} />
        <MiniStat label="ROUNDS" value={state?.rounds.length ?? 0} />
      </div>
      <section className="table-card">
        <div className="table-heading"><div><span className="eyebrow">ALL ROUNDS</span><h2>Group progress</h2></div></div>
        <div className="responsive-table">
          <table><thead><tr><th>ROUND</th><th>GAME TYPE</th><th>TABLE</th>{(state?.groups ?? []).map((group) => <th key={group.id}>{group.name.toUpperCase()}</th>)}</tr></thead>
            <tbody>{(state?.rounds ?? []).map((round) => <tr key={round.id}><td>R{round.roundNumber}</td><td>{round.gameTypeName}</td><td>{round.tableName}</td>{(state?.groups ?? []).map((group) => {
              const status = round.groups.find((item) => item.groupId === group.id)
              return <td key={group.id}><span className={`round-status ${status?.status === 'confirmed' ? 'done' : ''}`}>{status?.status.replaceAll('_', ' ') ?? '—'}</span></td>
            })}</tr>)}</tbody>
          </table>
        </div>
      </section>
    </PageHeading>
  )
}

function JokersPage() {
  const { state } = useTournamentState()
  const { player } = useIdentity(state?.players ?? [], state?.tournament?.id)
  const [allocations, setAllocations] = useState<JokerAllocation[]>([])
  const [allocationOpen, setAllocationOpen] = useState(false)
  const [maxJokers, setMaxJokers] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busyRoundId, setBusyRoundId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    void api.getJokers().then((response) => {
      if (!active) return
      setAllocations(response.allocations)
      setAllocationOpen(response.jokerAllocationOpen)
      setMaxJokers(response.maxJokersPerPlayer)
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Could not load Joker allocations.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [])

  if (!player) return <PageHeading eyebrow="BONUS POINTS" title="Jokers"><EmptyState icon={Sparkles} title="Choose your name first" description="Select your player name in the header to manage your Jokers." /></PageHeading>

  const team = state?.teams.find((item) => item.members.some((member) => member.id === player.id))
  const group = state?.groups.find((item) => item.teams.some((itemTeam) => itemTeam.id === team?.id))
  const allocatedCount = allocations.filter((allocation) => allocation.playerId === player.id).length
  const countForPlayer = (playerId: number) => allocations.filter((allocation) => allocation.playerId === playerId).length

  async function toggleJoker(round: Round, checked: boolean) {
    if (!player) return
    setBusyRoundId(round.id)
    setError('')
    setNotice('')
    try {
      const response = checked
        ? await api.allocateJoker(round.id, player.id)
        : await api.clearJoker(round.id, player.id)
      setAllocations(response.allocations)
      setNotice(checked ? 'Joker allocated.' : 'Joker removed.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update this Joker.')
    } finally {
      setBusyRoundId(null)
    }
  }

  return (
    <PageHeading eyebrow="BONUS POINTS" title="Jokers">
      <section className="joker-hero">
        <div className="joker-symbol">🃏</div>
        <div><span className="eyebrow">YOUR ALLOCATION · {allocatedCount} / {maxJokers}</span><h2>Make your move count.</h2><p>A Joker boosts tournament points by 50% on one round. In Duo mode it uses one Joker from each teammate.</p></div>
      </section>
      {!allocationOpen && <div className="notice-card"><Info size={17} /><span>Joker allocation is closed. Ask the organiser to open it.</span></div>}
      {!team && <div className="notice-card"><Info size={17} /><span>You need to be assigned to a team before allocating a Joker.</span></div>}
      <div className="round-grid">
        {(state?.rounds ?? []).map((round) => {
          const currentAllocation = allocations.find((allocation) =>
            allocation.roundId === round.id && allocation.playerId === player.id,
          )
          const groupStatus = round.groups.find((roundGroup) => roundGroup.groupId === group?.id)?.status
          const canAllocate = allocationOpen && round.jokerEligible && Boolean(team && group) &&
            round.status === 'active' && groupStatus === 'not_started'
          const limitReached = (round.playType === 'duo'
            ? (team?.members ?? []).some((member) => countForPlayer(member.id) >= maxJokers)
            : allocatedCount >= maxJokers) && !currentAllocation
          return (
            <label className={`joker-round${currentAllocation ? ' selected' : ''}`} key={round.id}>
              <input
                checked={Boolean(currentAllocation)}
                disabled={loading || busyRoundId === round.id || !canAllocate || limitReached}
                onChange={(event) => void toggleJoker(round, event.target.checked)}
                type="checkbox"
              />
              <div><span className="eyebrow">ROUND {round.roundNumber}</span><b>{round.gameTypeName}</b><span className="muted">{round.tableName}</span></div>
              <span className="joker-check">{currentAllocation ? '🃏' : '＋'}</span>
            </label>
          )
        })}
      </div>
      {loading && <p className="muted">Loading Joker allocations…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="success-message" role="status">{notice}</p>}
    </PageHeading>
  )
}

function CommentsPage() {
  const { state, reload } = useTournamentState()
  const { player } = useIdentity(state?.players ?? [], state?.tournament?.id)
  const [body, setBody] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    void api.getComments().then((response) => {
      if (active) setEnabled(response.commentsEnabled)
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Could not load comments.')
    })
    return () => { active = false }
  }, [])

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = body.trim()
    if (!text || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.postComment(text, player?.id ?? null)
      setBody('')
      await reload()
      setNotice('Comment posted.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not post this comment.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageHeading eyebrow="COMMUNITY" title="Comments">
      <section className="table-card comments-card">
        <p className="muted">Comments are anonymous. The 5 most recent ones also scroll along the bottom of the TV screen.</p>
        {!enabled ? <div className="notice-card"><Info size={17} /><span>Comments are switched off by the admin.</span></div> : (
          <form onSubmit={(event) => void submitComment(event)}>
            <label className="field-label" htmlFor="comment">Your comment <span>{255 - Array.from(body).length} characters left</span></label>
            <textarea id="comment" maxLength={255} onChange={(event) => setBody(event.target.value)} rows={3} value={body} />
            <button className="button button-primary" disabled={busy || !body.trim()} type="submit">{busy ? 'Posting…' : 'Post comment'}</button>
          </form>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success-message" role="status">{notice}</p>}
        <div className="comments-list">
          {(state?.comments ?? []).length ? state?.comments.map((comment) => (
            <article className="comment-item" key={comment.id}><p>{comment.body}</p><time>{new Date(comment.createdAt).toLocaleString()}</time></article>
          )) : <EmptyState icon={MessageCircle} title="No comments yet" description="Be the first!" />}
        </div>
      </section>
    </PageHeading>
  )
}

function ProfilePage() {
  const { state } = useTournamentState()
  const { player } = useIdentity(state?.players ?? [], state?.tournament?.id)
  if (!player) return <PageHeading eyebrow="PLAYER CARD" title="Profile"><EmptyState icon={Users} title="Choose your name first" description="Select your player name in the header to see your tournament profile." /></PageHeading>
  const team = state?.teams.find((item) => item.members.some((member) => member.id === player.id))
  const mate = team?.members.find((member) => member.id !== player.id)
  return (
    <PageHeading eyebrow="PLAYER CARD" title="Profile">
      <section className="profile-hero">
        <div className="profile-avatar">{iconGlyph(player.iconKey ?? team?.iconKey ?? 'person')}</div>
        <div><span className="eyebrow">PLAYER PROFILE</span><h2>{player.name}</h2><p>{team ? `${team.name}${mate ? ` · with ${mate.name}` : ''}` : 'No team yet'}</p></div>
      </section>
      <div className="profile-stats">
        <StatCard label="ALLROUND RANK" value="—" icon={Trophy} />
        <StatCard label="BEST SINGLE" value="—" icon={Activity} />
        <StatCard label="BEST TEAM" value="—" icon={Users} />
        <StatCard label="JOKERS USED" value={`0 / ${state?.tournament?.maxJokersPerPlayer ?? 0}`} icon={Sparkles} />
      </div>
      <section className="table-card"><div className="table-heading"><div><span className="eyebrow">YOUR JOURNEY</span><h2>Round by round</h2></div></div>
        {(state?.rounds ?? []).map((round) => <div className="profile-round" key={round.id}><b>R{round.roundNumber}</b><span>{round.gameTypeName}</span><span>{round.tableName}</span><span className="muted">Not played yet</span></div>)}
      </section>
    </PageHeading>
  )
}

function AchievementsPage() {
  const { state } = useTournamentState()
  const { player } = useIdentity(state?.players ?? [], state?.tournament?.id)
  const playerId = player?.id
  const published = state?.tournament?.status === 'published'
  const [result, setResult] = useState<{ playerId: number; achievements: PlayerAchievementsResponse } | null>(null)
  const [failure, setFailure] = useState<{ playerId: number; message: string } | null>(null)

  useEffect(() => {
    if (playerId === undefined || !published) return
    let active = true
    void api.playerAchievements(playerId).then((achievements) => {
      if (active) {
        setResult({ playerId, achievements })
        setFailure(null)
      }
    }).catch((reason: unknown) => {
      if (active) {
        setFailure({
          playerId,
          message: reason instanceof Error ? reason.message : 'Could not load achievements.',
        })
      }
    })
    return () => { active = false }
  }, [playerId, published])

  const achievements = result && result.playerId === player?.id ? result.achievements : null
  const error = failure && failure.playerId === player?.id ? failure.message : ''
  const unlocked = new Map((achievements?.unlocked ?? []).map((item) => [item.key, item]))
  const progress = achievements?.catalogue.length
    ? Math.round((unlocked.size / achievements.catalogue.length) * 100)
    : 0

  return (
    <PageHeading eyebrow="MILESTONES" title="Achievements">
      {!player ? (
        <EmptyState icon={Award} title="Choose your name first" description="Achievements are tracked for each player." />
      ) : !published ? (
        <div className="notice-card"><Info size={17} /><span>Achievements become available after the tournament is published.</span></div>
      ) : error ? (
        <p className="form-error" role="alert">{error}</p>
      ) : achievements ? (
        <>
          <div className="achievement-progress"><div className="achievement-medal">🏅</div><div><span className="eyebrow">YOUR COLLECTION</span><h2>{player.name} · {unlocked.size} of {achievements.catalogue.length} unlocked</h2><div className="progress-track"><span style={{ width: `${progress}%` }} /></div></div></div>
          <div className="achievement-grid">{achievements.catalogue.map((achievement) => {
            const earned = unlocked.get(achievement.key)
            return (
              <article className={`achievement-tile ${earned ? 'unlocked' : 'locked'}`} key={achievement.key}>
                <span>{ACHIEVEMENT_EMOJI[achievement.key] ?? '🏅'}</span>
                <b>{achievement.name}</b>
                <p className="achievement-rule">{achievement.rule}</p>
                <small>{achievement.rarity.toUpperCase()} · {earned ? `Unlocked ${new Date(earned.earnedAt).toLocaleDateString()}` : 'Locked'}</small>
                {earned?.roundNumber !== null && earned?.roundNumber !== undefined && <small>Round {earned.roundNumber}</small>}
              </article>
            )
          })}</div>
        </>
      ) : <p className="muted" role="status">Loading achievements…</p>}
    </PageHeading>
  )
}

function AdminDashboard() {
  const { state, reload } = useTournamentState()
  const tournament = state?.tournament
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const tiles = [
    { label: 'Players', value: state?.players.length ?? 0, icon: Users },
    { label: 'Teams', value: state?.teams.filter((team) => !team.isDummy).length ?? 0, icon: Shield },
    { label: 'Groups', value: state?.groups.length ?? 0, icon: Grid2X2 },
    { label: 'Rounds', value: state?.rounds.length ?? 0, icon: Activity },
  ]

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.createTournament(name.trim(), 'pinball')
      await reload()
      setName('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the tournament.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageHeading eyebrow="CONTROL CENTER" title="Dashboard">
      {tournament ? (
        <>
          <section className="admin-welcome">
            <div><span className="eyebrow">YOUR TOURNAMENT</span><h1>{iconGlyph('pinball')} {tournament.name}</h1><p>Created tournament workspace · {tournament.status}</p></div>
            <Link className="button button-secondary" to="/admin/tournament">Manage tournament <ArrowRight size={15} /></Link>
          </section>
          <div className="admin-stat-grid">{tiles.map((item) => <StatCard key={item.label} label={item.label} value={item.value} icon={item.icon} />)}</div>
          <section className="table-card setup-card">
            <div><span className="eyebrow">SETUP CHECK</span><h2>{state?.groups.length ? 'Keep building your tournament' : 'Set up your first groups'}</h2><p className="muted">Add players, make teams, and arrange groups before you publish.</p></div>
            <Link className="button button-primary" to="/admin/tournament">Open tournament setup <ArrowRight size={15} /></Link>
          </section>
        </>
      ) : (
        <section className="table-card create-tournament">
          <span className="eyebrow">GET STARTED</span><h2>Create a tournament</h2>
          <p className="muted">Start with a draft. Players won’t see it until you publish.</p>
          <form onSubmit={(event) => void create(event)}>
            <label className="field-label" htmlFor="tournament-name">Tournament name</label>
            <input id="tournament-name" maxLength={120} onChange={(event) => setName(event.target.value)} placeholder="The Zone Pinball Tournament" required value={name} />
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button button-primary" disabled={busy || !name.trim()} type="submit">{busy ? 'Creating…' : 'Create draft tournament'} <ArrowRight size={15} /></button>
          </form>
        </section>
      )}
      <div className="admin-stat-grid compact-stats">
        {tiles.map((item) => <StatCard key={item.label} label={item.label} value={item.value} icon={item.icon} />)}
      </div>
    </PageHeading>
  )
}

function AdminTournament() {
  const { state } = useTournamentState()
  const { pathname } = useLocation()
  const selectedTab = pathname.split('/').filter(Boolean).at(-1) ?? 'tournament'
  const tabs = [
    ['overview', 'Overview'],
    ['players', 'Players'],
    ['teams', 'Teams'],
    ['groups', 'Groups'],
    ['rounds', 'Rounds'],
    ['comments', 'Comments'],
  ] as const

  return (
    <PageHeading eyebrow="TOURNAMENT SETUP" title="Tournament">
      <nav aria-label="Tournament setup" className="admin-tabs">
        {tabs.map(([key, label]) => (
          <NavLink
            className={({ isActive }) => (isActive ? 'selected' : '')}
            end={key === 'overview'}
            key={key}
            to={key === 'overview' ? '/admin/tournament' : `/admin/tournament/${key}`}
          >
            {label}
          </NavLink>
        ))}
      </nav>
      {selectedTab === 'players' ? (
        <AdminPlayers />
      ) : selectedTab === 'teams' ? (
        <AdminTeams />
      ) : selectedTab === 'groups' ? (
        <AdminGroups />
      ) : selectedTab === 'rounds' ? (
        <AdminRounds />
      ) : selectedTab === 'comments' ? (
        <AdminCommentSettings />
      ) : selectedTab === 'overview' || selectedTab === 'tournament' ? (
        <>
          <div className="admin-stat-grid">
            <StatCard label="Players" value={state?.players.length ?? 0} icon={Users} />
            <StatCard label="Teams" value={state?.teams.length ?? 0} icon={Shield} />
            <StatCard label="Groups" value={state?.groups.length ?? 0} icon={Grid2X2} />
            <StatCard label="Rounds" value={state?.rounds.length ?? 0} icon={Activity} />
          </div>
          <section className="table-card">
            <div className="table-heading"><div><span className="eyebrow">SETUP CHECKLIST</span><h2>Before publishing</h2></div><span className="status-pill draft"><i /> Draft</span></div>
            <ul className="check-list">{[
              [Boolean(state?.teams.some((team) => !team.isDummy)), 'Add at least one team'],
              [Boolean(state?.groups.length), 'Create a group'],
              [Boolean(state?.teams.every((team) => team.isDummy || team.members.length === 2)), 'Complete each team'],
              [Boolean(state?.groups.every((group) => group.teams.length === 2)), 'Assign two teams to every group'],
            ].map(([ok, label]) => <li key={String(label)}><span className={ok ? 'check-ok' : ''}>{ok ? '✓' : '○'}</span>{label}</li>)}</ul>
          </section>
          <section className="table-card">
            <div className="table-heading"><div><span className="eyebrow">ROUNDS</span><h2>Round overview</h2></div><Link className="button button-primary button-small" to="/admin/tournament/rounds">Add round <ArrowRight size={14} /></Link></div>
            {(state?.rounds ?? []).length ? <div className="responsive-table"><table><thead><tr><th>#</th><th>GAME TYPE</th><th>TABLE</th><th>STATUS</th></tr></thead><tbody>{state?.rounds.map((round) => <tr key={round.id}><td>{round.roundNumber}</td><td>{round.gameTypeName}</td><td>{round.tableName}</td><td>{round.status}</td></tr>)}</tbody></table></div> : <EmptyState icon={Grid2X2} title="No rounds yet" description="Add a round after setting up game types and Tables." /> }
          </section>
        </>
      ) : (
        <EmptyState
          icon={selectedTab === 'teams' ? Shield : selectedTab === 'groups' ? Grid2X2 : selectedTab === 'rounds' ? Activity : MessageCircle}
          title={`${tabs.find(([key]) => key === selectedTab)?.[1] ?? 'This section'} setup`}
          description="Use the dedicated organiser tools to manage this part of the tournament."
        />
      )}
    </PageHeading>
  )
}

function AdminCommentSettings() {
  const { state, reload } = useTournamentState()
  const enabled = state?.tournament?.commentsEnabled ?? false
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function toggle() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.setCommentsEnabled(!enabled)
      await reload()
      setNotice(`Comments ${enabled ? 'disabled' : 'enabled'}.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update comment settings.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="table-card comments-card">
      <span className="eyebrow">PLAYER COMMUNITY</span>
      <h2>Anonymous comments</h2>
      <p className="muted">Comments are shown without a player name. Recent posts can also appear on the TV scoreboard.</p>
      <div className="setting-row">
        <div><b>Allow comments</b><span>{enabled ? 'Players can post comments.' : 'Comments are currently switched off.'}</span></div>
        <button
          aria-pressed={enabled}
          className={`button ${enabled ? 'button-secondary' : 'button-primary'}`}
          disabled={busy || !state?.tournament}
          onClick={() => void toggle()}
          type="button"
        >
          {busy ? 'Saving…' : enabled ? 'Disable comments' : 'Enable comments'}
        </button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="success-message" role="status">{notice}</p>}
    </section>
  )
}

function AdminJokers() {
  const { state, reload } = useTournamentState()
  const tournament = state?.tournament
  const allocationOpen = tournament?.jokerAllocationOpen ?? false
  const [maxJokers, setMaxJokers] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const maxJokersValue = maxJokers ?? tournament?.maxJokersPerPlayer ?? 0

  async function save(settings: { jokerAllocationOpen?: boolean; maxJokersPerPlayer?: number }, message: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const updatedSettings = await api.updateJokerSettings(settings)
      if (settings.maxJokersPerPlayer !== undefined) setMaxJokers(updatedSettings.maxJokersPerPlayer)
      await reload()
      setNotice(message)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update Joker settings.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageHeading eyebrow="BONUS POINTS" title="Joker settings">
      <section className="table-card comments-card">
        <span className="eyebrow">PLAYER ALLOCATION</span>
        <h2>Manage Jokers</h2>
        <p className="muted">Choose whether players can assign Jokers and set the per-player allocation limit.</p>
        <div className="setting-row">
          <div><b>Allow Joker allocation</b><span>{allocationOpen ? 'Players can assign Jokers to eligible rounds.' : 'Joker allocation is closed.'}</span></div>
          <button
            aria-pressed={allocationOpen}
            className={`button ${allocationOpen ? 'button-secondary' : 'button-primary'}`}
            disabled={busy || !tournament}
            onClick={() => void save({ jokerAllocationOpen: !allocationOpen }, `Joker allocation ${allocationOpen ? 'closed' : 'opened'}.`)}
            type="button"
          >
            {busy ? 'Saving…' : allocationOpen ? 'Close allocation' : 'Open allocation'}
          </button>
        </div>
        <form className="inline-form joker-limit-form" onSubmit={(event) => {
          event.preventDefault()
          void save({ maxJokersPerPlayer: maxJokersValue }, 'Joker limit updated.')
        }}>
          <label htmlFor="max-jokers">Maximum Jokers per player</label>
          <select
            id="max-jokers"
            onChange={(event) => setMaxJokers(Number(event.target.value))}
            value={maxJokersValue}
          >
            {Array.from({ length: 11 }, (_, count) => <option key={count} value={count}>{count}</option>)}
          </select>
          <button
            className="button button-primary"
            disabled={busy || !tournament || !Number.isSafeInteger(maxJokersValue) || maxJokersValue < 0 || maxJokersValue > 10 || maxJokersValue === tournament?.maxJokersPerPlayer}
            type="submit"
          >
            {busy ? 'Saving…' : 'Save limit'}
          </button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success-message" role="status">{notice}</p>}
      </section>
    </PageHeading>
  )
}

function AdminPlayers() {
  const { state, reload } = useTournamentState()
  const [name, setName] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingName, setEditingName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function createPlayer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.createPlayer(name.trim())
      await reload()
      setName('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add this player.')
    } finally {
      setBusy(false)
    }
  }

  async function savePlayer(playerId: number) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.updatePlayer(playerId, editingName.trim())
      await reload()
      setEditingId(null)
      setEditingName('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update this player.')
    } finally {
      setBusy(false)
    }
  }

  async function deletePlayer(playerId: number, playerName: string) {
    if (!window.confirm(`Delete ${playerName}? Their scores and Joker allocations will also be removed.`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await api.deletePlayer(playerId)
      await reload()
      setNotice(result.impact.teamBecomesIncomplete
        ? `${playerName} was deleted. ${result.impact.teamName} now needs another player.`
        : `${playerName} was deleted.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete this player.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="table-card create-tournament">
        <span className="eyebrow">PLAYER ROSTER</span>
        <h2>Add a player</h2>
        <form className="admin-player-form" onSubmit={(event) => void createPlayer(event)}>
          <label className="field-label" htmlFor="new-player-name">Player name</label>
          <input
            autoComplete="off"
            id="new-player-name"
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
            required
            value={name}
          />
          <button className="button button-primary" disabled={busy || !name.trim()} type="submit">
            {busy ? 'Saving…' : 'Add player'}
          </button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success-message" role="status">{notice}</p>}
      </section>
      <section className="table-card">
        <div className="table-heading"><div><span className="eyebrow">ROSTER</span><h2>{state?.players.length ?? 0} players</h2></div></div>
        {(state?.players.length ?? 0) > 0 ? (
          <div className="responsive-table">
            <table>
              <thead><tr><th>PLAYER</th><th>TEAM</th><th>ACTIONS</th></tr></thead>
              <tbody>
                {state?.players.map((player) => {
                  const team = state.teams.find((item) => item.members.some((member) => member.id === player.id))
                  const editing = editingId === player.id
                  return (
                    <tr key={player.id}>
                      <td>
                        {editing ? (
                          <input
                            aria-label={`Player name for ${player.name}`}
                            maxLength={60}
                            onChange={(event) => setEditingName(event.target.value)}
                            value={editingName}
                          />
                        ) : <span className="table-player">{iconGlyph(player.iconKey ?? team?.iconKey ?? 'person')} {player.name}</span>}
                      </td>
                      <td>{team?.name ?? <span className="muted">Unassigned</span>}</td>
                      <td>
                        <div className="admin-row-actions">
                          {editing ? (
                            <>
                              <button className="button button-primary button-small" disabled={busy || !editingName.trim()} onClick={() => void savePlayer(player.id)} type="button">Save</button>
                              <button className="text-button" disabled={busy} onClick={() => setEditingId(null)} type="button">Cancel</button>
                            </>
                          ) : (
                            <>
                              <button className="button button-secondary button-small" disabled={busy} onClick={() => { setEditingId(player.id); setEditingName(player.name); setError(''); setNotice('') }} type="button">Edit</button>
                              <button className="button button-danger button-small" disabled={busy} onClick={() => void deletePlayer(player.id, player.name)} type="button">Delete</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Users} title="No players yet" description="Add players here before assigning them to teams." />}
      </section>
    </>
  )
}

function AdminTeams() {
  const { state, reload } = useTournamentState()
  const [name, setName] = useState('')
  const [player1Id, setPlayer1Id] = useState('')
  const [player2Id, setPlayer2Id] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingName, setEditingName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const teams = state?.teams ?? []
  const assignedPlayers = new Set(teams.flatMap((team) => team.members.map((member) => member.id)))
  const availablePlayers = (state?.players ?? []).filter((player) => !assignedPlayers.has(player.id))
  const realTeams = teams.filter((team) => !team.isDummy)

  async function createTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const first = Number(player1Id)
    const second = Number(player2Id)
    if (!first || !second || first === second) {
      setError('Choose two different players for the team.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.createTeam({ name: name.trim(), player1Id: first, player2Id: second })
      await reload()
      setName('')
      setPlayer1Id('')
      setPlayer2Id('')
      setNotice('Team created.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create this team.')
    } finally {
      setBusy(false)
    }
  }

  async function saveTeam(teamId: number) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.updateTeam(teamId, { name: editingName.trim() })
      await reload()
      setEditingId(null)
      setNotice('Team updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update this team.')
    } finally {
      setBusy(false)
    }
  }

  async function deleteTeam(teamId: number, teamName: string) {
    if (!window.confirm(`Delete ${teamName}? Group assignments, Duo results, and Joker allocations for this team will also be removed.`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.deleteTeam(teamId)
      await reload()
      setNotice(`${teamName} deleted.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete this team.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="table-card create-tournament">
        <span className="eyebrow">TEAM ROSTER</span>
        <h2>Create a team</h2>
        <form className="admin-entity-form" onSubmit={(event) => void createTeam(event)}>
          <label className="field-label" htmlFor="new-team-name">Team name</label>
          <input id="new-team-name" maxLength={80} onChange={(event) => setName(event.target.value)} required value={name} />
          <label className="field-label" htmlFor="team-player-one">Player 1</label>
          <select id="team-player-one" onChange={(event) => setPlayer1Id(event.target.value)} required value={player1Id}>
            <option value="">Choose an unassigned player</option>
            {availablePlayers.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
          </select>
          <label className="field-label" htmlFor="team-player-two">Player 2</label>
          <select id="team-player-two" onChange={(event) => setPlayer2Id(event.target.value)} required value={player2Id}>
            <option value="">Choose an unassigned player</option>
            {availablePlayers.filter((player) => String(player.id) !== player1Id).map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
          </select>
          <button className="button button-primary" disabled={busy || availablePlayers.length < 2} type="submit">
            {busy ? 'Saving…' : 'Create team'}
          </button>
        </form>
        {availablePlayers.length < 2 && <p className="muted">Add at least two unassigned players first.</p>}
        <p className="muted">The Dummies team is maintained automatically for odd player counts.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success-message" role="status">{notice}</p>}
      </section>
      <section className="table-card">
        <div className="table-heading"><div><span className="eyebrow">TEAMS</span><h2>{realTeams.length} real teams</h2></div></div>
        {teams.length ? (
          <div className="responsive-table">
            <table>
              <thead><tr><th>TEAM</th><th>PLAYERS</th><th>GROUP</th><th>ACTIONS</th></tr></thead>
              <tbody>
                {teams.map((team) => {
                  const group = state?.groups.find((item) => item.teams.some((itemTeam) => itemTeam.id === team.id))
                  const editing = editingId === team.id
                  return (
                    <tr className={team.isDummy ? 'dummy-row' : ''} key={team.id}>
                      <td>{editing ? <input aria-label={`Team name for ${team.name}`} maxLength={80} onChange={(event) => setEditingName(event.target.value)} value={editingName} /> : <span className="table-player">{iconGlyph(team.iconKey)} {team.name}{team.isDummy && <small>automatic</small>}</span>}</td>
                      <td>{team.members.map((member) => member.name).join(' + ') || <span className="muted">Incomplete</span>}</td>
                      <td>{group?.name ?? <span className="muted">Unassigned</span>}</td>
                      <td>
                        {!team.isDummy && (
                          <div className="admin-row-actions">
                            {editing ? (
                              <>
                                <button className="button button-primary button-small" disabled={busy || !editingName.trim()} onClick={() => void saveTeam(team.id)} type="button">Save</button>
                                <button className="text-button" disabled={busy} onClick={() => setEditingId(null)} type="button">Cancel</button>
                              </>
                            ) : (
                              <>
                                <button className="button button-secondary button-small" disabled={busy} onClick={() => { setEditingId(team.id); setEditingName(team.name); setError(''); setNotice('') }} type="button">Edit</button>
                                <button className="button button-danger button-small" disabled={busy} onClick={() => void deleteTeam(team.id, team.name)} type="button">Delete</button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Shield} title="No teams yet" description="Create teams from the player roster." />}
      </section>
    </>
  )
}

function AdminGroups() {
  const { state, reload } = useTournamentState()
  const [name, setName] = useState('')
  const [firstTeamId, setFirstTeamId] = useState('')
  const [secondTeamId, setSecondTeamId] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingName, setEditingName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const groups = state?.groups ?? []
  const assignedTeams = new Set(groups.flatMap((group) => group.teams.map((team) => team.id)))
  const availableTeams = (state?.teams ?? []).filter((team) => !assignedTeams.has(team.id))

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const first = Number(firstTeamId)
    const second = Number(secondTeamId)
    if (!first || !second || first === second) {
      setError('Choose two different teams for the group.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.createGroup(name.trim(), [first, second])
      await reload()
      setName('')
      setFirstTeamId('')
      setSecondTeamId('')
      setNotice('Group created.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create this group.')
    } finally {
      setBusy(false)
    }
  }

  async function saveGroup(groupId: number) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.updateGroup(groupId, { name: editingName.trim() })
      await reload()
      setEditingId(null)
      setNotice('Group updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update this group.')
    } finally {
      setBusy(false)
    }
  }

  async function deleteGroup(groupId: number, groupName: string) {
    if (!window.confirm(`Delete ${groupName}? Its round progress and entered results will also be removed.`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.deleteGroup(groupId)
      await reload()
      setNotice(`${groupName} deleted.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete this group.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="table-card create-tournament">
        <span className="eyebrow">GROUP SETUP</span>
        <h2>Create a group</h2>
        <form className="admin-entity-form" onSubmit={(event) => void createGroup(event)}>
          <label className="field-label" htmlFor="new-group-name">Group name</label>
          <input id="new-group-name" maxLength={40} onChange={(event) => setName(event.target.value)} required value={name} />
          <label className="field-label" htmlFor="group-team-one">First team</label>
          <select id="group-team-one" onChange={(event) => setFirstTeamId(event.target.value)} required value={firstTeamId}>
            <option value="">Choose an unassigned team</option>
            {availableTeams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select>
          <label className="field-label" htmlFor="group-team-two">Second team</label>
          <select id="group-team-two" onChange={(event) => setSecondTeamId(event.target.value)} required value={secondTeamId}>
            <option value="">Choose an unassigned team</option>
            {availableTeams.filter((team) => String(team.id) !== firstTeamId).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select>
          <button className="button button-primary" disabled={busy || availableTeams.length < 2} type="submit">
            {busy ? 'Saving…' : 'Create group'}
          </button>
        </form>
        {availableTeams.length < 2 && <p className="muted">Two unassigned teams are needed to create a group.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success-message" role="status">{notice}</p>}
      </section>
      <section className="table-card">
        <div className="table-heading"><div><span className="eyebrow">GROUPS</span><h2>{groups.length} groups</h2></div></div>
        {groups.length ? (
          <div className="responsive-table">
            <table>
              <thead><tr><th>GROUP</th><th>TEAMS</th><th>ACTIONS</th></tr></thead>
              <tbody>
                {groups.map((group) => {
                  const editing = editingId === group.id
                  return (
                    <tr key={group.id}>
                      <td>{editing ? <input aria-label={`Group name for ${group.name}`} maxLength={40} onChange={(event) => setEditingName(event.target.value)} value={editingName} /> : <b>{group.name}</b>}</td>
                      <td>{group.teams.map((team) => team.name).join(' · ') || <span className="muted">No teams assigned</span>}</td>
                      <td>
                        <div className="admin-row-actions">
                          {editing ? (
                            <>
                              <button className="button button-primary button-small" disabled={busy || !editingName.trim()} onClick={() => void saveGroup(group.id)} type="button">Save</button>
                              <button className="text-button" disabled={busy} onClick={() => setEditingId(null)} type="button">Cancel</button>
                            </>
                          ) : (
                            <>
                              <button className="button button-secondary button-small" disabled={busy} onClick={() => { setEditingId(group.id); setEditingName(group.name); setError(''); setNotice('') }} type="button">Edit</button>
                              <button className="button button-danger button-small" disabled={busy} onClick={() => void deleteGroup(group.id, group.name)} type="button">Delete</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Grid2X2} title="No groups yet" description="Assign teams to groups before adding rounds." />}
      </section>
    </>
  )
}

function AdminRounds() {
  const { state, reload } = useTournamentState()
  const [gameTypes, setGameTypes] = useState<Awaited<ReturnType<typeof api.getGameTypes>>['gameTypes']>([])
  const [tables, setTables] = useState<Awaited<ReturnType<typeof api.getTables>>['tables']>([])
  const [gameTypeId, setGameTypeId] = useState('')
  const [tableId, setTableId] = useState('')
  const [targetScore, setTargetScore] = useState('')
  const [notes, setNotes] = useState('')
  const [jokerEligible, setJokerEligible] = useState(true)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    void Promise.all([api.getGameTypes(), api.getTables()]).then(([types, availableTables]) => {
      if (!active) return
      setGameTypes(types.gameTypes)
      setTables(availableTables.tables)
      setGameTypeId(String(types.gameTypes.find((item) => item.isActive)?.id ?? ''))
      setTableId(String(availableTables.tables.find((item) => item.isActive)?.id ?? ''))
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Could not load round options.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [])

  const selectedGameType = gameTypes.find((item) => item.id === Number(gameTypeId))
  const targetRequired = selectedGameType?.winningMethod === 'closest' ||
    selectedGameType?.ruleKind === 'rush_to_target' ||
    selectedGameType?.ruleKind === 'closest_to_target'

  async function createRound(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedGameType || !tableId) return
    if (targetRequired && (!targetScore.trim() || !Number.isSafeInteger(Number(targetScore)) || Number(targetScore) < 0)) {
      setError('Enter a whole-number target score for this Game Type.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const input: { gameTypeId: number; tableId: number; targetScore?: number; notes?: string; jokerEligible?: boolean } = {
        gameTypeId: selectedGameType.id,
        tableId: Number(tableId),
        jokerEligible,
        notes: notes.trim(),
      }
      if (targetRequired) input.targetScore = Number(targetScore)
      await api.createRound(input)
      await reload()
      setTargetScore('')
      setNotes('')
      setNotice('Round created.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create this round.')
    } finally {
      setBusy(false)
    }
  }

  async function changeLifecycle(round: Round, action: 'cancel' | 'restore') {
    const verb = action === 'cancel' ? 'cancel' : 'restore'
    if (!window.confirm(`${verb === 'cancel' ? 'Cancel' : 'Restore'} Round ${round.roundNumber}?`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (action === 'cancel') await api.cancelRound(round.id)
      else await api.restoreRound(round.id)
      await reload()
      setNotice(`Round ${round.roundNumber} ${action === 'cancel' ? 'cancelled' : 'restored'}.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : `Could not ${verb} this round.`)
    } finally {
      setBusy(false)
    }
  }

  async function deleteRound(round: Round) {
    const confirmationText = window.prompt(`Type ROUND ${round.roundNumber} to permanently delete this round and its scores.`)
    if (confirmationText !== `ROUND ${round.roundNumber}`) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.deleteRound(round.id, confirmationText)
      await reload()
      setNotice(`Round ${round.roundNumber} deleted.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete this round.')
    } finally {
      setBusy(false)
    }
  }

  const activeGameTypes = gameTypes.filter((item) => item.isActive)
  const activeTables = tables.filter((item) => item.isActive)

  return (
    <>
      <section className="table-card create-tournament">
        <span className="eyebrow">ADD A ROUND</span><h2>Choose a Game Type and Table</h2>
        {loading ? <p className="muted">Loading round options…</p> : (
          <form onSubmit={(event) => void createRound(event)}>
            <label className="field-label" htmlFor="round-game-type">Game Type</label>
            <select id="round-game-type" onChange={(event) => setGameTypeId(event.target.value)} required value={gameTypeId}>
              {activeGameTypes.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.playType}</option>)}
            </select>
            <label className="field-label" htmlFor="round-table">Table</label>
            <select id="round-table" onChange={(event) => setTableId(event.target.value)} required value={tableId}>
              {activeTables.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {targetRequired && (
              <>
                <label className="field-label" htmlFor="round-target">Target score</label>
                <input id="round-target" inputMode="numeric" min="0" onChange={(event) => setTargetScore(event.target.value)} required step="1" type="number" value={targetScore} />
              </>
            )}
            <label className="field-label" htmlFor="round-notes">Notes for players</label>
            <textarea id="round-notes" maxLength={2000} onChange={(event) => setNotes(event.target.value)} rows={3} value={notes} />
            <label className="check-option"><input checked={jokerEligible} onChange={(event) => setJokerEligible(event.target.checked)} type="checkbox" /> Allow Joker allocation for this round</label>
            <button className="button button-primary" disabled={busy || !activeGameTypes.length || !activeTables.length} type="submit">{busy ? 'Saving…' : 'Create round'}</button>
          </form>
        )}
        {!loading && !activeGameTypes.length && <p className="muted">Add an active Game Type before creating rounds.</p>}
        {!loading && !activeTables.length && <p className="muted">Add an active Table before creating rounds.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success-message" role="status">{notice}</p>}
      </section>
      <section className="table-card">
        <div className="table-heading"><div><span className="eyebrow">SCHEDULE</span><h2>{state?.rounds.length ?? 0} rounds</h2></div></div>
        {(state?.rounds.length ?? 0) > 0 ? (
          <div className="responsive-table">
            <table>
              <thead><tr><th>#</th><th>GAME TYPE</th><th>TABLE</th><th>GROUPS</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
              <tbody>
                {state?.rounds.map((round) => (
                  <tr key={round.id}>
                    <td>{round.roundNumber}</td>
                    <td>{round.gameTypeName}</td>
                    <td>{round.tableName}</td>
                    <td>{round.groups.filter((item) => item.status === 'confirmed').length}/{round.groups.length} confirmed</td>
                    <td><span className={`round-status${round.status === 'cancelled' ? '' : ' done'}`}>{round.status}</span></td>
                    <td>
                      <div className="admin-row-actions">
                        {round.status === 'active' ? (
                          <button className="button button-secondary button-small" disabled={busy} onClick={() => void changeLifecycle(round, 'cancel')} type="button">Cancel</button>
                        ) : (
                          <button className="button button-secondary button-small" disabled={busy} onClick={() => void changeLifecycle(round, 'restore')} type="button">Restore</button>
                        )}
                        <button className="button button-danger button-small" disabled={busy} onClick={() => void deleteRound(round)} type="button">Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Activity} title="No rounds yet" description="Create a Game Type and add Tables, then schedule the first round." />}
      </section>
    </>
  )
}

function AdminGameTypes() {
  const { reload } = useTournamentState()
  const [gameTypes, setGameTypes] = useState<AdminGameType[]>([])
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [descriptionNl, setDescriptionNl] = useState('')
  const [ruleKind, setRuleKind] = useState('one_ball')
  const [playType, setPlayType] = useState<'single' | 'duo'>('single')
  const [tableGameSetup, setTableGameSetup] = useState<'one_player' | 'two_player' | 'four_player'>('one_player')
  const [measurement, setMeasurement] = useState<'score' | 'time'>('score')
  const [winningMethod, setWinningMethod] = useState<'highest' | 'lowest' | 'closest'>('highest')
  const [extraBallDefault, setExtraBallDefault] = useState<'play' | 'dont_play' | 'just_plunge'>('play')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingName, setEditingName] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function refresh() {
    const response = await api.getGameTypes()
    setGameTypes(response.gameTypes)
  }

  useEffect(() => {
    let active = true
    void api.getGameTypes().then((response) => {
      if (active) setGameTypes(response.gameTypes)
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Could not load Game Types.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [])

  async function createGameType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.createGameType({
        name: name.trim(),
        shortDescription: description.trim(),
        shortDescriptionNl: descriptionNl.trim(),
        ruleKind,
        playType,
        tableGameSetup,
        measurement,
        winningMethod,
        extraBallDefault,
      })
      await Promise.all([refresh(), reload()])
      setName('')
      setDescription('')
      setDescriptionNl('')
      setNotice('Game Type created with its default rule settings.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create this Game Type.')
    } finally {
      setBusy(false)
    }
  }

  async function updateGameType(id: number, patch: { name?: string; isActive?: boolean }) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.updateGameType(id, patch)
      await Promise.all([refresh(), reload()])
      setEditingId(null)
      setNotice('Game Type updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update this Game Type.')
    } finally {
      setBusy(false)
    }
  }

  async function deleteGameType(gameType: AdminGameType) {
    if ((gameType.usedByRounds ?? 0) > 0) {
      setError('This Game Type is used by existing rounds. Deactivate it instead.')
      return
    }
    if (!window.confirm(`Delete Game Type “${gameType.name}”?`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.deleteGameType(gameType.id)
      await Promise.all([refresh(), reload()])
      setNotice(`${gameType.name} deleted.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete this Game Type.')
    } finally {
      setBusy(false)
    }
  }

  const ruleKinds = [
    'one_ball', 'one_minute', 'start_multiball', 'start_mission', 'duo_blindfolded',
    'duo_one_ball_each', 'duo_one_flipper_each', 'duo_switch', 'limited_flips',
    'one_handed', 'rush_to_target', 'dead_flipper', 'closest_to_target', 'lowest_score', 'custom',
  ]

  return (
    <PageHeading eyebrow="ORGANISER TOOLS" title="Game Types">
      <section className="table-card create-tournament">
        <span className="eyebrow">RULE LIBRARY</span><h2>Add a Game Type</h2>
        <p className="muted">The server supplies safe defaults for the selected rule. You can refine the round-specific settings when adding a round.</p>
        <form className="admin-entity-form" onSubmit={(event) => void createGameType(event)}>
          <label className="field-label" htmlFor="game-type-name">Name</label>
          <input id="game-type-name" maxLength={100} onChange={(event) => setName(event.target.value)} required value={name} />
          <label className="field-label" htmlFor="game-type-description">Short description (English)</label>
          <input id="game-type-description" maxLength={255} onChange={(event) => setDescription(event.target.value)} required value={description} />
          <label className="field-label" htmlFor="game-type-description-nl">Short description (Dutch)</label>
          <input id="game-type-description-nl" maxLength={255} onChange={(event) => setDescriptionNl(event.target.value)} value={descriptionNl} />
          <label className="field-label" htmlFor="game-type-rule">Rule</label>
          <select
            id="game-type-rule"
            onChange={(event) => {
              const next = event.target.value
              setRuleKind(next)
              setPlayType(next.startsWith('duo_') ? 'duo' : 'single')
            }}
            value={ruleKind}
          >
            {ruleKinds.map((rule) => <option key={rule} value={rule}>{rule.replaceAll('_', ' ')}</option>)}
          </select>
          <label className="field-label" htmlFor="game-type-play">Play type</label>
          <select id="game-type-play" onChange={(event) => setPlayType(event.target.value as 'single' | 'duo')} value={playType}>
            <option value="single">Single</option><option value="duo">Duo</option>
          </select>
          <label className="field-label" htmlFor="game-type-setup">Table setup</label>
          <select id="game-type-setup" onChange={(event) => setTableGameSetup(event.target.value as typeof tableGameSetup)} value={tableGameSetup}>
            <option value="one_player">One player</option><option value="two_player">Two player</option><option value="four_player">Four player</option>
          </select>
          <label className="field-label" htmlFor="game-type-measurement">Measurement</label>
          <select
            id="game-type-measurement"
            onChange={(event) => {
              const next = event.target.value as typeof measurement
              setMeasurement(next)
              if (next === 'time' && winningMethod === 'closest') setWinningMethod('lowest')
            }}
            value={measurement}
          >
            <option value="score">Score</option><option value="time">Time</option>
          </select>
          <label className="field-label" htmlFor="game-type-winning">Winning method</label>
          <select id="game-type-winning" onChange={(event) => setWinningMethod(event.target.value as typeof winningMethod)} value={winningMethod}>
            <option value="highest">Highest</option><option value="lowest">Lowest</option><option disabled={measurement === 'time'} value="closest">Closest to target</option>
          </select>
          <label className="field-label" htmlFor="game-type-extra-ball">Extra ball rule</label>
          <select id="game-type-extra-ball" onChange={(event) => setExtraBallDefault(event.target.value as typeof extraBallDefault)} value={extraBallDefault}>
            <option value="play">Play extra balls</option><option value="dont_play">Do not play</option><option value="just_plunge">Just plunge</option>
          </select>
          <button className="button button-primary" disabled={busy || !name.trim() || !description.trim()} type="submit">{busy ? 'Saving…' : 'Create Game Type'}</button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success-message" role="status">{notice}</p>}
      </section>
      <section className="table-card">
        <div className="table-heading"><div><span className="eyebrow">GAME TYPES</span><h2>{gameTypes.length} rules</h2></div></div>
        {loading ? <p className="muted">Loading Game Types…</p> : gameTypes.length ? (
          <div className="responsive-table">
            <table>
              <thead><tr><th>GAME TYPE</th><th>MODE</th><th>ROUNDS</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
              <tbody>
                {gameTypes.map((gameType) => (
                  <tr key={gameType.id}>
                    <td>{editingId === gameType.id ? <input aria-label={`Game Type name for ${gameType.name}`} maxLength={100} onChange={(event) => setEditingName(event.target.value)} value={editingName} /> : <><b>{gameType.name}</b><small className="muted table-subtitle">{gameType.ruleKind.replaceAll('_', ' ')}</small></>}</td>
                    <td>{gameType.playType} · {gameType.measurement}</td>
                    <td>{gameType.usedByRounds ?? 0}</td>
                    <td><span className={`round-status ${gameType.isActive ? 'done' : ''}`}>{gameType.isActive ? 'Active' : 'Inactive'}</span></td>
                    <td>
                      <div className="admin-row-actions">
                        {editingId === gameType.id ? (
                          <>
                            <button className="button button-primary button-small" disabled={busy || !editingName.trim()} onClick={() => void updateGameType(gameType.id, { name: editingName.trim() })} type="button">Save</button>
                            <button className="text-button" disabled={busy} onClick={() => setEditingId(null)} type="button">Cancel</button>
                          </>
                        ) : (
                          <>
                            <button className="button button-secondary button-small" disabled={busy} onClick={() => { setEditingId(gameType.id); setEditingName(gameType.name); setError('') }} type="button">Edit</button>
                            <button className="button button-secondary button-small" disabled={busy} onClick={() => void updateGameType(gameType.id, { isActive: !gameType.isActive })} type="button">{gameType.isActive ? 'Deactivate' : 'Activate'}</button>
                            <button className="button button-danger button-small" disabled={busy || (gameType.usedByRounds ?? 0) > 0} onClick={() => void deleteGameType(gameType)} type="button">Delete</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Activity} title="No Game Types yet" description="Create a Game Type before scheduling rounds." />}
      </section>
    </PageHeading>
  )
}

function AdminTables() {
  const { reload } = useTournamentState()
  const [tables, setTables] = useState<{ id: number; name: string; isActive: boolean; usedByRounds: number }[]>([])
  const [name, setName] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingName, setEditingName] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function refresh() {
    const response = await api.getTables()
    setTables(response.tables)
  }

  useEffect(() => {
    let active = true
    void api.getTables().then((response) => {
      if (active) setTables(response.tables)
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : 'Could not load Tables.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [])

  async function createTable(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.createTable(name.trim())
      await Promise.all([refresh(), reload()])
      setName('')
      setNotice('Table added.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add this Table.')
    } finally {
      setBusy(false)
    }
  }

  async function updateTable(id: number, patch: { name?: string; isActive?: boolean }) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.updateTable(id, patch)
      await Promise.all([refresh(), reload()])
      setEditingId(null)
      setNotice('Table updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update this Table.')
    } finally {
      setBusy(false)
    }
  }

  async function deleteTable(table: { id: number; name: string; usedByRounds: number }) {
    if (table.usedByRounds > 0) {
      setError('This Table is used by existing rounds. Deactivate it instead.')
      return
    }
    if (!window.confirm(`Delete the Table “${table.name}”?`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api.deleteTable(table.id)
      await Promise.all([refresh(), reload()])
      setNotice(`${table.name} deleted.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete this Table.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageHeading eyebrow="ORGANISER TOOLS" title="Tables">
      <section className="table-card create-tournament">
        <span className="eyebrow">MACHINE LIBRARY</span><h2>Add a Table</h2>
        <form onSubmit={(event) => void createTable(event)}>
          <label className="field-label" htmlFor="new-table-name">Table name</label>
          <input id="new-table-name" maxLength={80} onChange={(event) => setName(event.target.value)} required value={name} />
          <button className="button button-primary" disabled={busy || !name.trim()} type="submit">{busy ? 'Saving…' : 'Add Table'}</button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="success-message" role="status">{notice}</p>}
      </section>
      <section className="table-card">
        <div className="table-heading"><div><span className="eyebrow">LIBRARY</span><h2>{tables.length} Tables</h2></div></div>
        {loading ? <p className="muted">Loading Tables…</p> : tables.length ? (
          <div className="responsive-table">
            <table>
              <thead><tr><th>TABLE</th><th>ROUNDS</th><th>STATUS</th><th>ACTIONS</th></tr></thead>
              <tbody>
                {tables.map((table) => (
                  <tr key={table.id}>
                    <td>{editingId === table.id ? <input aria-label={`Table name for ${table.name}`} maxLength={80} onChange={(event) => setEditingName(event.target.value)} value={editingName} /> : <b>{table.name}</b>}</td>
                    <td>{table.usedByRounds}</td>
                    <td><span className={`round-status ${table.isActive ? 'done' : ''}`}>{table.isActive ? 'Active' : 'Inactive'}</span></td>
                    <td>
                      <div className="admin-row-actions">
                        {editingId === table.id ? (
                          <>
                            <button className="button button-primary button-small" disabled={busy || !editingName.trim()} onClick={() => void updateTable(table.id, { name: editingName.trim() })} type="button">Save</button>
                            <button className="text-button" disabled={busy} onClick={() => setEditingId(null)} type="button">Cancel</button>
                          </>
                        ) : (
                          <>
                            <button className="button button-secondary button-small" disabled={busy} onClick={() => { setEditingId(table.id); setEditingName(table.name); setError('') }} type="button">Edit</button>
                            <button className="button button-secondary button-small" disabled={busy} onClick={() => void updateTable(table.id, { isActive: !table.isActive })} type="button">{table.isActive ? 'Deactivate' : 'Activate'}</button>
                            <button className="button button-danger button-small" disabled={busy || table.usedByRounds > 0} onClick={() => void deleteTable(table)} type="button">Delete</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Grid2X2} title="No Tables yet" description="Add a Table before creating rounds." />}
      </section>
    </PageHeading>
  )
}

function AdminReports() {
  const { state } = useTournamentState()
  const reports = [
    ['Allround standings', state?.standings?.allround ?? []],
    ['Best Single standings', state?.standings?.bestSingle ?? []],
    ['Best Team standings', state?.standings?.bestTeam ?? []],
  ] as const
  const completedGroups = (state?.rounds ?? []).flatMap((round) =>
    round.groups.map((group) => group.status === 'confirmed'),
  ).filter(Boolean).length
  const totalGroups = (state?.rounds ?? []).reduce((count, round) => count + round.groups.length, 0)

  return (
    <PageHeading eyebrow="TOURNAMENT ANALYTICS" title="Reports">
      <div className="admin-stat-grid">
        <StatCard label="Players" value={state?.players.length ?? 0} icon={Users} />
        <StatCard label="Rounds" value={state?.rounds.length ?? 0} icon={Activity} />
        <StatCard label="Confirmed groups" value={`${completedGroups} / ${totalGroups}`} icon={ChartNoAxesCombined} />
        <StatCard label="Comments" value={state?.comments.length ?? 0} icon={MessageCircle} />
      </div>
      <div className="report-grid">
        {reports.map(([title, rows]) => (
          <section className="table-card" key={title}>
            <div className="table-heading"><div><span className="eyebrow">LIVE RESULTS</span><h2>{title}</h2></div></div>
            {rows.filter((row) => !row.isDummy).length ? (
              <div className="responsive-table">
                <table>
                  <thead><tr><th>RANK</th><th>NAME</th><th>POINTS</th></tr></thead>
                  <tbody>{rows.filter((row) => !row.isDummy).slice(0, 10).map((row) => (
                    <tr key={row.id}>
                      <td><span className={`rank-badge rank-${row.rank ?? 0}`}>{row.rank ?? '—'}</span></td>
                      <td>{row.name}</td>
                      <td><b>{formatPoints(row.points)}</b></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <EmptyState icon={ChartNoAxesCombined} title="No confirmed results" description="Standings appear after groups are confirmed." />}
          </section>
        ))}
      </div>
    </PageHeading>
  )
}

function AdminPodium() {
  const { state } = useTournamentState()
  const winners = (state?.standings?.allround ?? []).filter((row) => !row.isDummy && (row.rank ?? 99) <= 3)
  return (
    <PageHeading eyebrow="AWARDS CEREMONY" title="Podium">
      <section className="podium-preview table-card">
        <div><span className="eyebrow">ALLROUND PODIUM</span><h2>Current leaders</h2><p className="muted">The TV scoreboard rotates through Allround, Best Single, and Best Team standings automatically.</p></div>
        {winners.length ? (
          <div className="podium-list">
            {winners.map((winner) => (
              <div className={`podium-entry podium-rank-${winner.rank}`} key={winner.id}>
                <span>{winner.rank === 1 ? '🥇' : winner.rank === 2 ? '🥈' : '🥉'}</span>
                <b>{winner.name}</b>
                <strong>{formatPoints(winner.points)} pts</strong>
              </div>
            ))}
          </div>
        ) : <EmptyState icon={Trophy} title="No podium yet" description="The leaders will appear when groups confirm results." />}
        <Link className="button button-primary" target="_blank" to="/tv">Open TV scoreboard <ArrowRight size={15} /></Link>
      </section>
    </PageHeading>
  )
}

function AdminSection({ title, description, icon: Icon }: { title: string; description: string; icon: LucideIcon }) {
  const { state } = useTournamentState()
  const list = title === 'Tables'
    ? state?.tables.map((item) => item.name) ?? []
    : title === 'Game Types'
      ? state?.gameTypes.map((item) => item.name) ?? []
      : []
  return (
    <PageHeading eyebrow="ORGANISER TOOLS" title={title}>
      <section className="table-card section-intro"><div className="section-icon"><Icon size={20} /></div><div><h2>{title}</h2><p className="muted">{description}</p></div><button className="button button-primary" disabled type="button">Add {title === 'Tables' ? 'Table' : title === 'Game Types' ? 'Game Type' : 'item'} <ArrowRight size={15} /></button></section>
      {list.length ? <div className="table-card admin-list">{list.map((name) => <div className="admin-list-item" key={name}><span>{name}</span><ChevronRight size={16} /></div>)}</div> : <EmptyState icon={Icon} title={`No ${title.toLowerCase()} to show`} description="This section will update when the organiser adds data." />}
    </PageHeading>
  )
}

function AdminCatchAll() {
  const location = useLocation()
  const path = location.pathname.replace('/admin/', '')
  if (path === 'tournament') return <AdminTournament />
  if (path === 'tables') return <AdminTables />
  if (path === 'game-types') return <AdminGameTypes />
  if (path === 'reports') return <AdminReports />
  if (path === 'podium') return <AdminPodium />
  if (path === 'jokers') return <AdminJokers />
  const config: Record<string, [string, string, LucideIcon]> = {
    'game-types': ['Game Types', 'Manage the reusable rules and settings used to create rounds.', Activity],
    jokers: ['Jokers', 'Manage Joker allocation and the tournament-wide limit.', Sparkles],
    reports: ['Reports', 'Review live reports and current tournament results.', ChartNoAxesCombined],
    achievements: ['Achievements', 'Review unlocked achievements and player progress.', Award],
    podium: ['Podium', 'Run the prize ceremony on the TV scoreboard.', Trophy],
    settings: ['Settings', 'Manage passwords, themes, and TV scoreboard preferences.', Shield],
    tables: ['Tables', 'Manage the reusable Table library.', Grid2X2],
  }
  const [title, description, icon] = config[path] ?? ['Tournament', 'Manage tournament data and settings.', Trophy]
  return <AdminSection title={title} description={description} icon={icon} />
}

function TvPage() {
  const { state, connectionIssue } = useTournamentState()
  const [slide, setSlide] = useState(0)
  const standings = [
    { title: 'Allround', rows: state?.standings?.allround ?? [] },
    { title: 'Best Single', rows: state?.standings?.bestSingle ?? [] },
    { title: 'Best Team', rows: state?.standings?.bestTeam ?? [] },
  ]
  const currentSlide = standings[slide]
  const comments = (state?.comments ?? []).slice(0, 5)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSlide((current) => (current + 1) % standings.length)
    }, 12_000)
    return () => window.clearInterval(timer)
  }, [standings.length])

  return (
    <main className="tv-screen">
      <header className="tv-header"><div><span className="brand-icon">🕹️</span><span>{state?.tournament?.name ?? 'The Zone Pinball Tournament'}</span></div><span className="tv-live"><i /> {connectionIssue ? 'RECONNECTING' : 'LIVE SCOREBOARD'}</span></header>
      {state?.tournament?.status !== 'published' ? <div className="tv-empty"><span>🏆</span><h1>The scoreboard appears as soon as the tournament is published.</h1></div> : (
        <div className="tv-board">
          <div className="tv-title">
            <div><span className="eyebrow">CURRENT STANDINGS</span><h1>{currentSlide.title}</h1></div>
            <div className="tv-title-tools">
              <span className="tv-updated">Data refreshes automatically</span>
              <div aria-label="Scoreboard views" className="tv-slide-controls">
                {standings.map((item, index) => (
                  <button
                    aria-label={`Show ${item.title}`}
                    aria-pressed={slide === index}
                    className={slide === index ? 'active' : ''}
                    key={item.title}
                    onClick={() => setSlide(index)}
                    type="button"
                  />
                ))}
              </div>
            </div>
          </div>
          <div aria-live="polite" className="tv-list" key={currentSlide.title}>
            {currentSlide.rows.slice(0, 12).map((row, index) => (
              <div className={`tv-row ${index < 3 ? `tv-place-${index + 1}` : ''}`} key={row.id}>
                <b className="tv-rank">{row.rank ?? index + 1}</b>
                <span className="tv-player">{iconGlyph(row.iconKey ?? 'person')} {row.name}</span>
                <b className="tv-points">{row.points.toFixed(2).replace(/\.?0+$/, '')}<small>PTS</small></b>
              </div>
            ))}
            {!currentSlide.rows.length && <p className="tv-no-results">Confirmed scores will appear here.</p>}
          </div>
          {comments.length > 0 && (
            <div aria-label="Recent comments" className="tv-comment-ticker">
              {comments.map((comment) => <span key={comment.id}>{comment.body}</span>)}
            </div>
          )}
        </div>
      )}
    </main>
  )
}

function NotFoundPage() {
  return <PageHeading eyebrow="PAGE NOT FOUND" title="That route isn’t here"><EmptyState icon={CircleHelp} title="Nothing to see here" description="Use the menu to get back to the tournament." /></PageHeading>
}

function PageHeading({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return <div className="page-wrap"><div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1></div><span className="page-accent" /></div>{children}</div>
}

function MiniStat({ label, value }: { label: string; value: number | string }) {
  return <div className="mini-stat"><span>{label}</span><b>{value}</b></div>
}

function StatCard({ label, value, icon: Icon }: { label: string; value: number | string; icon: LucideIcon }) {
  return <div className="stat-card"><span className="stat-icon"><Icon size={18} /></span><span className="stat-label">{label}</span><b>{value}</b><span className="stat-delta"><span>LIVE</span></span></div>
}

function EmptyState({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={20} /></span><h3>{title}</h3><p>{description}</p></div>
}

function useIdentity(players: Player[], tournamentId: number | undefined) {
  const storageKey = `tz-player-${tournamentId ?? 'none'}`
  const playerId = useSyncExternalStore(
    subscribeToIdentity,
    () => readPlayerId(storageKey),
    () => null,
  )
  return { player: players.find((person) => person.id === playerId) }
}

function subscribeToIdentity(onChange: () => void) {
  window.addEventListener('storage', onChange)
  window.addEventListener('tornooi:identity-changed', onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener('tornooi:identity-changed', onChange)
  }
}

function readPlayerId(storageKey: string): number | null {
  const stored = window.localStorage.getItem(storageKey)
  if (!stored) return null
  const id = Number(stored)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function adminTitle(path: string) {
  const item = ADMIN_NAV.find((entry) => entry.to === path)
  if (item) return item.label
  const part = path.split('/').filter(Boolean).at(-1) ?? 'dashboard'
  return part.replaceAll('-', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

const ACHIEVEMENT_EMOJI: Record<AchievementKey, string> = {
  champion: '🏆',
  wooden_spoon: '🥄',
  dream_team: '⭐',
  beat_the_clock: '⏱️',
  millionaire: '💰',
  iron_player: '🦾',
  chatterbox: '💬',
  famous: '🌟',
  whos_that: '👀',
  plugged_in: '🔌',
  iconic_player: '🖼️',
  makeover: '🎨',
  partners_in_crime: '🃏',
  curious: '🔍',
  podium_regular: '🥉',
  rock_bottom_twice: '🪨',
  middle_of_the_road: '🛣️',
  so_close: '🎯',
  steady_eddie: '⚖️',
  comeback_kid: '📈',
  free_fall: '📉',
  king_of_the_hill: '👑',
  joker_paid_off: '🃏',
  no_show: '🌫️',
  all_for_the_team: '🤝',
  hat_trick: '🎩',
  photo_finish: '📸',
  rollercoaster: '🎢',
  perfect_joker: '✨',
  joker_backfire: '💥',
  above_average: '📊',
  early_bird: '🐦',
  double_joker: '🎴',
  collector: '🏅',
}
