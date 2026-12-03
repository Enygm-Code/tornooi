import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { api, ApiError, SESSION_EXPIRED_EVENT } from './lib/api'
import type { SessionStatus } from './shared/model'
import { DataProvider, LanguageProvider, SessionContext, ToastProvider, useSession } from './app/context'
import PlayerShell from './pages/player/PlayerShell'
import HomePage from './pages/player/HomePage'
import RoundPage from './pages/player/RoundPage'
import StandingsPage from './pages/player/StandingsPage'
import OverviewPage from './pages/player/OverviewPage'
import JokersPage from './pages/player/JokersPage'
import CommentsPage from './pages/player/CommentsPage'
import ProfilePage from './pages/player/ProfilePage'
import AchievementsPage from './pages/player/AchievementsPage'
import TimerPage from './pages/player/TimerPage'
import ScorePage from './pages/ScorePage'
import AdminLogin from './pages/admin/AdminLogin'
import AdminShell from './pages/admin/AdminShell'
import Dashboard from './pages/admin/Dashboard'
import TournamentPage from './pages/admin/TournamentPage'
import GameTypesPage from './pages/admin/GameTypesPage'
import AdminJokersPage from './pages/admin/AdminJokersPage'
import ReportsPage from './pages/admin/ReportsPage'
import AdminAchievementsPage from './pages/admin/AdminAchievementsPage'
import PodiumPage from './pages/admin/PodiumPage'
import SettingsPage from './pages/admin/SettingsPage'
import TablesPage from './pages/admin/TablesPage'
import TvPage from './pages/tv/TvPage'
import NotFoundPage from './pages/player/NotFoundPage'
import './styles/base.css'

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthRoot />
      </ToastProvider>
    </BrowserRouter>
  )
}

function AuthRoot() {
  const [session, setSession] = useState<SessionStatus>({ eventAuthenticated: false, adminAuthenticated: false })
  const [checking, setChecking] = useState(true)
  const [startupError, setStartupError] = useState('')

  const check = useCallback(async () => {
    try {
      setSession(await api.session())
      setStartupError('')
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
    const first = window.setTimeout(() => void check(), 0)
    // Any 401 locks the gate again.
    const onExpired = () => setSession({ eventAuthenticated: false, adminAuthenticated: false })
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => {
      window.clearTimeout(first)
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
    }
  }, [check])

  if (checking) {
    return (
      <main className="gate-screen">
        <p className="muted">🏆 Connecting to the tournament…</p>
      </main>
    )
  }
  if (!session.eventAuthenticated) {
    return <EventGate onAuthenticated={setSession} onRetry={() => void check()} startupError={startupError} />
  }
  return (
    <SessionContext.Provider value={{ session, setSession }}>
      <Routes>
        <Route path="/tv" element={<TvRoot />} />
        <Route path="/admin/*" element={<AdminRoot />} />
        <Route path="/*" element={<PlayerRoot />} />
      </Routes>
    </SessionContext.Provider>
  )
}

function PlayerRoot() {
  return (
    <DataProvider intervalMs={10_000}>
      <Routes>
        <Route element={<PlayerShell />}>
          <Route index element={<HomePage />} />
          <Route path="rounds" element={<HomePage />} />
          <Route path="rounds/:roundId" element={<RoundPage />} />
          <Route path="rounds/:roundId/score/:groupId" element={<ScorePage />} />
          <Route path="rounds/:roundId/timer" element={<TimerPage />} />
          <Route path="standings" element={<StandingsPage />} />
          <Route path="overview" element={<OverviewPage />} />
          <Route path="jokers" element={<JokersPage />} />
          <Route path="comments" element={<CommentsPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="achievements" element={<AchievementsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </DataProvider>
  )
}

function AdminRoot() {
  const { session } = useSession()
  return (
    <LanguageProvider lang="en">
      {!session.adminAuthenticated ? (
        <AdminLogin />
      ) : (
        <DataProvider intervalMs={15_000}>
          <Routes>
            <Route element={<AdminShell />}>
              <Route index element={<Dashboard />} />
              <Route path="tournament" element={<TournamentPage />} />
              <Route path="tournament/:tab" element={<TournamentPage />} />
              <Route path="score/:roundId/:groupId" element={<ScorePage />} />
              <Route path="game-types" element={<GameTypesPage />} />
              <Route path="jokers" element={<AdminJokersPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="achievements" element={<AdminAchievementsPage />} />
              <Route path="podium" element={<PodiumPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="tables" element={<TablesPage />} />
              <Route path="*" element={<Dashboard />} />
            </Route>
          </Routes>
        </DataProvider>
      )}
    </LanguageProvider>
  )
}

function TvRoot() {
  return (
    <LanguageProvider lang="en">
      <DataProvider intervalMs={8_000}>
        <TvPage />
      </DataProvider>
    </LanguageProvider>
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
    if (busy) return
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
      <div className="gate-card">
        <div aria-hidden="true" className="gate-emblem">
          🏆
        </div>
        <h1>The Zone Pinball Tournament</h1>
        <form onSubmit={submit}>
          <label className="field">
            <span className="field-label">Event password</span>
            <input
              autoComplete="current-password"
              autoFocus
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          {(error || startupError) && (
            <p className="form-error" role="alert">
              {error || startupError}
            </p>
          )}
          <button className="button button-primary button-wide" disabled={busy || !password} type="submit">
            {busy ? 'Unlocking…' : 'Enter'}
          </button>
        </form>
        <p className="gate-hint">Ask the organiser for the event password. This device stays unlocked for 7 days.</p>
        {startupError && (
          <button className="link-button" onClick={onRetry} type="button">
            Retry connection
          </button>
        )}
      </div>
    </main>
  )
}
