import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { useAdminTheme, useApplyTheme, useData, useSession, useToast } from '../../app/context'
import { Glyph, Pill } from '../../components/ui'
import { THEME_KEYS, THEME_LABELS, type ThemeKey } from '../../shared/model'
import '../../styles/admin.css'

const MENU: readonly { to: string; label: string; end?: boolean }[] = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/tournament', label: 'Tournament' },
  { to: '/admin/game-types', label: 'Game Types' },
  { to: '/admin/jokers', label: 'Jokers' },
  { to: '/admin/reports', label: 'Reports' },
  { to: '/admin/achievements', label: 'Achievements' },
  { to: '/admin/podium', label: 'Podium' },
  { to: '/admin/settings', label: 'Settings' },
  { to: '/admin/tables', label: 'Tables' },
]

export default function AdminShell() {
  const { s, connectionIssue } = useData()
  const { setSession } = useSession()
  const [theme, setTheme] = useAdminTheme()
  useApplyTheme(theme)
  const navigate = useNavigate()
  const toast = useToast()
  const tournament = s.tournament

  async function logout() {
    try {
      setSession(await api.logoutAdmin())
      navigate('/')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not log out.')
    }
  }

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <span aria-hidden="true">🏆</span>
          <span>Admin</span>
        </div>
        <nav aria-label="Admin menu" className="admin-nav">
          {MENU.map((item) => (
            <NavLink className={({ isActive }) => `admin-nav-link${isActive ? ' active' : ''}`} end={item.end} key={item.to} to={item.to}>
              {item.label}
            </NavLink>
          ))}
          <hr />
          <a className="admin-nav-link" href="/" rel="noopener" target="_blank">
            Player view ↗
          </a>
          <a className="admin-nav-link" href="/tv" rel="noopener" target="_blank">
            TV scoreboard ↗
          </a>
          <button className="admin-nav-link admin-nav-button" onClick={() => void logout()} type="button">
            Log out
          </button>
        </nav>
      </aside>
      <div className="admin-main">
        <header className="admin-header">
          <div className="row">
            {tournament ? (
              <>
                <Glyph iconKey={tournament.iconKey} className="admin-header-icon" />
                <b className="admin-header-name">{tournament.name}</b>
                <Pill tone={tournament.status === 'published' ? 'good' : 'warn'}>
                  {tournament.status === 'published' ? 'Published' : 'Draft'}
                </Pill>
                <Pill tone={tournament.jokerAllocationOpen ? 'accent' : 'muted'}>
                  Jokers {tournament.jokerAllocationOpen ? 'open' : 'closed'}
                </Pill>
              </>
            ) : (
              <span className="muted">No tournament yet</span>
            )}
            {connectionIssue && <Pill tone="bad">Connection problem — retrying…</Pill>}
          </div>
          <label className="row small">
            <span className="muted">Theme</span>
            <select className="admin-theme-select" onChange={(event) => setTheme(event.target.value as ThemeKey)} value={theme}>
              {THEME_KEYS.map((key) => (
                <option key={key} value={key}>
                  {THEME_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
        </header>
        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
