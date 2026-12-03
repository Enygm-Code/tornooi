import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import {
  LanguageProvider,
  setLocalValue,
  useApplyTheme,
  useData,
  useMe,
  usePlayerTheme,
  useStoredLang,
  useT,
} from '../../app/context'
import { AchievementToast } from '../../components/AchievementToast'
import { ThemeDecorations } from '../../components/ThemeDecorations'
import { Glyph, Modal } from '../../components/ui'
import { api } from '../../lib/api'
import { syncPush } from '../../lib/push'
import { isThemeKey, THEME_KEYS, THEME_LABELS } from '../../shared/model'
import type { Lang } from '../../i18n'
import { isPublished, OPEN_PICKER_EVENT, useLocalString } from './playerShared'
import '../../styles/player.css'

export default function PlayerShell() {
  const [lang, setLang] = useStoredLang()
  return (
    <LanguageProvider lang={lang}>
      <ShellInner lang={lang} setLang={setLang} />
    </LanguageProvider>
  )
}

const THEME_CHANGED_KEY = 'tz-theme-changed'

function ShellInner({ lang, setLang }: { lang: Lang; setLang: (lang: Lang) => void }) {
  const t = useT()
  const { s, connectionIssue } = useData()
  const { player, playerId, setPlayerId } = useMe()
  const [theme, setTheme] = usePlayerTheme()
  const [pickerOpen, setPickerOpen] = useState(false)
  const published = isPublished(s)
  const tournamentId = s.tournament?.id ?? null
  useApplyTheme(theme)

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  useEffect(() => {
    const open = () => setPickerOpen(true)
    window.addEventListener(OPEN_PICKER_EVENT, open)
    return () => window.removeEventListener(OPEN_PICKER_EVENT, open)
  }, [])

  // "claimed" once per device and player.
  const claimedKey = `tz-sent-claimed-${tournamentId}-${playerId}`
  const claimedSent = useLocalString(claimedKey) === '1'
  useEffect(() => {
    if (!published || playerId === null || claimedSent) return
    setLocalValue(claimedKey, '1')
    void api.recordPlayerAction(playerId, 'claimed').catch(() => setLocalValue(claimedKey, null))
  }, [published, playerId, claimedSent, claimedKey])

  // "theme" once the theme was changed on this device.
  const themeChanged = useLocalString(THEME_CHANGED_KEY) === '1'
  const themeKey = `tz-sent-theme-${tournamentId}-${playerId}`
  const themeSent = useLocalString(themeKey) === '1'
  useEffect(() => {
    if (!published || playerId === null || !themeChanged || themeSent) return
    setLocalValue(themeKey, '1')
    void api.recordPlayerAction(playerId, 'theme').catch(() => setLocalValue(themeKey, null))
  }, [published, playerId, themeChanged, themeSent, themeKey])

  // Keep the push subscription in line with the chosen name and language.
  useEffect(() => {
    if (!published) return
    void syncPush(playerId, lang)
  }, [published, playerId, lang])

  const showComments = (s.tournament !== null && published) || s.commentsEnabled
  const nav = [
    { to: '/', key: 'nav.rounds', end: true },
    { to: '/standings', key: 'nav.standings' },
    { to: '/overview', key: 'nav.overview' },
    { to: '/jokers', key: 'nav.jokers' },
    ...(showComments ? [{ to: '/comments', key: 'nav.comments' }] : []),
    { to: '/profile', key: 'nav.profile' },
    { to: '/achievements', key: 'nav.achievements' },
  ]
  const players = [...s.players].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="player-app">
      <ThemeDecorations theme={theme} />
      <header className="player-header">
        <div className="player-title-row">
          <Link className="player-brand" to="/">
            <span className="player-brand-icon">
              {s.tournament ? <Glyph iconKey={s.tournament.iconKey} /> : '🏆'}
            </span>
            <span className="player-brand-name">{s.tournament?.name ?? 'The Zone Pinball Tournament'}</span>
          </Link>
          <Link className="player-admin-link" to="/admin">
            {t('header.admin')}
          </Link>
        </div>
        <div className="player-controls">
          <button
            className={`me-chip${player ? ' chosen' : ''}`}
            disabled={s.players.length === 0}
            onClick={() => setPickerOpen(true)}
            type="button"
          >
            <span aria-hidden="true">👤</span> {player ? player.name : t('header.whoAreYou')}
          </button>
          <div aria-label={t('header.language')} className="lang-switch" role="group">
            {(['en', 'nl'] as const).map((code) => (
              <button
                aria-pressed={lang === code}
                className={lang === code ? 'active' : ''}
                key={code}
                onClick={() => setLang(code)}
                type="button"
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
          <label className="theme-select">
            <span className="sr-only">{t('header.theme')}</span>
            <select
              onChange={(event) => {
                if (!isThemeKey(event.target.value)) return
                setTheme(event.target.value)
                setLocalValue(THEME_CHANGED_KEY, '1')
              }}
              value={theme}
            >
              {THEME_KEYS.map((key) => (
                <option key={key} value={key}>
                  🎨 {THEME_LABELS[key]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <nav aria-label="Menu" className="player-nav">
          {nav.map((item) => (
            <NavLink className={({ isActive }) => `player-nav-link${isActive ? ' active' : ''}`} end={item.end} key={item.to} to={item.to}>
              {t(item.key)}
            </NavLink>
          ))}
        </nav>
      </header>
      {connectionIssue && (
        <div className="connection-banner" role="status">
          {t('header.connection')}
        </div>
      )}
      <main className="player-main">
        <Outlet />
      </main>
      <AchievementToast />
      {pickerOpen && (
        <Modal onClose={() => setPickerOpen(false)} title={t('header.whoAreYou')}>
          <p className="muted">{t('home.whoIntro')}</p>
          <div className="picker-list">
            {players.map((p) => (
              <button
                className={`picker-item${p.id === playerId ? ' selected' : ''}`}
                key={p.id}
                onClick={() => {
                  setPlayerId(p.id)
                  setPickerOpen(false)
                }}
                type="button"
              >
                {p.name}
              </button>
            ))}
          </div>
          {playerId !== null && (
            <button
              className="button button-secondary"
              onClick={() => {
                setPlayerId(null)
                void syncPush(null, lang)
                setPickerOpen(false)
              }}
              type="button"
            >
              {t('header.notMe')}
            </button>
          )}
        </Modal>
      )}
    </div>
  )
}
