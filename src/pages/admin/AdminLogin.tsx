import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import { useAdminTheme, useApplyTheme, useSession } from '../../app/context'
import '../../styles/admin.css'

export default function AdminLogin() {
  const { setSession } = useSession()
  const [theme] = useAdminTheme()
  useApplyTheme(theme)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setSession(await api.adminLogin(password))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not log in.')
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
        <h1>Admin</h1>
        <form onSubmit={submit}>
          <label className="field">
            <span className="field-label">Admin password</span>
            <input
              autoComplete="current-password"
              autoFocus
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button button-primary button-wide" disabled={busy || !password} type="submit">
            {busy ? 'Logging in…' : 'Log in'}
          </button>
        </form>
        <Link to="/">← Back to the player view</Link>
      </div>
    </main>
  )
}
