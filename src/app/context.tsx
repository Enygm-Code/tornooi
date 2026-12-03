import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { api, ApiError } from '../lib/api'
import { computeAll, EMPTY_STANDINGS, type Computed } from '../shared/compute'
import {
  DEFAULT_TV_CONFIG,
  isThemeKey,
  type PlayerInfo,
  type SessionStatus,
  type StateSnapshot,
  type ThemeKey,
} from '../shared/model'
import { translate, type Lang, type TFunction, type TParams } from '../i18n'

// ------------------------------------------------------------------ session

export const SessionContext = createContext<{
  session: SessionStatus
  setSession: (value: SessionStatus) => void
} | null>(null)

export function useSession() {
  const value = useContext(SessionContext)
  if (!value) throw new Error('Session context is unavailable')
  return value
}

// ------------------------------------------------------------------ data

export const EMPTY_SNAPSHOT: StateSnapshot = {
  tournament: null,
  settings: { playerThemeDefault: 'the_zone', tvTheme: 'the_zone', tv: DEFAULT_TV_CONFIG, ceremony: null },
  players: [],
  teams: [],
  groups: [],
  rounds: [],
  roundGroups: [],
  results: [],
  jokers: [],
  commentsEnabled: false,
  comments: [],
  achievements: [],
  tables: [],
  gameTypes: [],
  standings: EMPTY_STANDINGS,
  admin: null,
  serverTime: new Date(0).toISOString(),
}

export interface DataValue {
  /** The latest snapshot (an empty one until the first load). */
  s: StateSnapshot
  /** Derived values (round rankings etc.); standings come from the server. */
  c: Computed
  loaded: boolean
  /** Re-fetch now (call after every mutation). */
  reload: () => Promise<void>
  /** True while polling fails; the old data is kept. */
  connectionIssue: boolean
  /** Overrides the polling interval (ms), e.g. 1500 on the TV while the podium runs. null = default. */
  setPollOverride: (ms: number | null) => void
}

const DataContext = createContext<DataValue | null>(null)

export function useData(): DataValue {
  const value = useContext(DataContext)
  if (!value) throw new Error('Data context is unavailable')
  return value
}

/** Polls GET /api/state while the tab is visible and immediately when it becomes visible again. */
export function DataProvider({ intervalMs, children }: { intervalMs: number; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<StateSnapshot | null>(null)
  const [connectionIssue, setConnectionIssue] = useState(false)
  const [pollOverride, setPollOverride] = useState<number | null>(null)
  const inFlight = useRef<Promise<void> | null>(null)

  const reload = useCallback(async () => {
    if (inFlight.current) return inFlight.current
    const run = (async () => {
      try {
        const next = await api.state()
        // Same object (304) → no re-render.
        setSnapshot((current) => (current === next ? current : next))
        setConnectionIssue(false)
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return
        setConnectionIssue(true)
      } finally {
        inFlight.current = null
      }
    })()
    inFlight.current = run
    return run
  }, [])

  const interval = pollOverride ?? intervalMs
  useEffect(() => {
    const first = window.setTimeout(() => void reload(), 0)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, interval)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [interval, reload])

  const s = snapshot ?? EMPTY_SNAPSHOT
  const c = useMemo(() => {
    const computed = computeAll(s)
    // The server's standings are authoritative.
    return snapshot ? { ...computed, standings: s.standings } : computed
  }, [s, snapshot])

  const value = useMemo<DataValue>(
    () => ({ s, c, loaded: snapshot !== null, reload, connectionIssue, setPollOverride }),
    [s, c, snapshot, reload, connectionIssue],
  )
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

// ------------------------------------------------------------------ language

const LANG_KEY = 'tz-lang'
const LanguageContext = createContext<Lang>('en')

export function LanguageProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LanguageContext.Provider value={lang}>{children}</LanguageContext.Provider>
}

export function useLang(): Lang {
  return useContext(LanguageContext)
}

/** t('key', {n: 1}) in the current language (English on admin/TV pages). */
export function useT(): TFunction {
  const lang = useLang()
  return useCallback((key: string, params?: TParams) => translate(lang, key, params), [lang])
}

const listeners = new Set<() => void>()
function emitLocal() {
  for (const listener of listeners) listener()
}
function subscribeLocal(listener: () => void) {
  listeners.add(listener)
  const onStorage = () => listener()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

function useLocalValue(key: string): string | null {
  return useSyncExternalStore(
    subscribeLocal,
    () => window.localStorage.getItem(key),
    () => null,
  )
}

export function setLocalValue(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // Private mode: keep working without persistence.
  }
  emitLocal()
  window.dispatchEvent(new CustomEvent('tornooi:local-change', { detail: key }))
}

/** The player-page language, remembered per device (default English). */
export function useStoredLang(): [Lang, (lang: Lang) => void] {
  const raw = useLocalValue(LANG_KEY)
  const lang: Lang = raw === 'nl' ? 'nl' : 'en'
  return [lang, useCallback((next: Lang) => setLocalValue(LANG_KEY, next), [])]
}

// ------------------------------------------------------------------ identity

const ME_KEY = 'tz-me'

/**
 * The "who are you" player of this device. Stored together with the tournament id,
 * so it is ignored after a new tournament.
 */
export function useMe(): {
  playerId: number | null
  player: PlayerInfo | null
  setPlayerId: (id: number | null) => void
} {
  const { s } = useData()
  const raw = useLocalValue(ME_KEY)
  const tournamentId = s.tournament?.id ?? null
  let playerId: number | null = null
  try {
    const parsed = raw ? (JSON.parse(raw) as { tournamentId?: unknown; playerId?: unknown }) : null
    if (parsed && parsed.tournamentId === tournamentId && typeof parsed.playerId === 'number') {
      playerId = parsed.playerId
    }
  } catch {
    playerId = null
  }
  const player = playerId === null ? null : s.players.find((p) => p.id === playerId) ?? null
  const setPlayerId = useCallback(
    (id: number | null) => {
      setLocalValue(ME_KEY, id === null || tournamentId === null ? null : JSON.stringify({ tournamentId, playerId: id }))
    },
    [tournamentId],
  )
  return { playerId: player ? playerId : null, player, setPlayerId }
}

// ------------------------------------------------------------------ themes

const PLAYER_THEME_KEY = 'tz-player-theme'
const ADMIN_THEME_KEY = 'tz-admin-theme'

/** The player's device theme; defaults to the admin's "default player theme". */
export function usePlayerTheme(): [ThemeKey, (theme: ThemeKey) => void] {
  const { s } = useData()
  const raw = useLocalValue(PLAYER_THEME_KEY)
  const theme = isThemeKey(raw) ? raw : s.settings.playerThemeDefault
  return [theme, useCallback((next: ThemeKey) => setLocalValue(PLAYER_THEME_KEY, next), [])]
}

/** The admin's device theme (default White). */
export function useAdminTheme(): [ThemeKey, (theme: ThemeKey) => void] {
  const raw = useLocalValue(ADMIN_THEME_KEY)
  const theme = isThemeKey(raw) ? raw : 'white'
  return [theme, useCallback((next: ThemeKey) => setLocalValue(ADMIN_THEME_KEY, next), [])]
}

/** Applies a theme to <html data-theme>. */
export function useApplyTheme(theme: ThemeKey) {
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
}

/** Reads/writes a one-off per-device flag ("sent once per device"). */
export function useDeviceFlag(key: string): [boolean, () => void] {
  const raw = useLocalValue(key)
  return [raw === '1', useCallback(() => setLocalValue(key, '1'), [key])]
}

// ------------------------------------------------------------------ toasts

export type ToastKind = 'success' | 'error'
interface ToastItem {
  id: number
  kind: ToastKind
  message: string
}

const ToastContext = createContext<{ show: (kind: ToastKind, message: string) => void } | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const nextId = useRef(1)
  const show = useCallback((kind: ToastKind, message: string) => {
    const id = nextId.current++
    setItems((current) => [...current.slice(-3), { id, kind, message }])
    window.setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), kind === 'error' ? 6000 : 3500)
  }, [])
  const value = useMemo(() => ({ show }), [show])
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {items.map((item) => (
          <div className={`toast toast-${item.kind}`} key={item.id} role={item.kind === 'error' ? 'alert' : 'status'}>
            <span>{item.kind === 'success' ? '✓' : '⚠'}</span>
            <span>{item.message}</span>
            <button
              aria-label="Close"
              className="toast-close"
              onClick={() => setItems((current) => current.filter((x) => x.id !== item.id))}
              type="button"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const value = useContext(ToastContext)
  if (!value) throw new Error('Toast context is unavailable')
  return useMemo(
    () => ({
      success: (message: string) => value.show('success', message),
      error: (message: string) => value.show('error', message),
    }),
    [value],
  )
}

/**
 * Runs an async action once at a time: prevents double submissions, shows a
 * toast and re-fetches the state afterwards.
 */
export function useAction() {
  const { reload } = useData()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const run = useCallback(
    async <T,>(action: () => Promise<T>, success?: string): Promise<T | undefined> => {
      if (busyRef.current) return undefined
      busyRef.current = true
      setBusy(true)
      try {
        const result = await action()
        if (success) toast.success(success)
        await reload()
        return result
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Something went wrong. Please try again.')
        await reload()
        return undefined
      } finally {
        busyRef.current = false
        setBusy(false)
      }
    },
    [reload, toast],
  )
  return { busy, run }
}
