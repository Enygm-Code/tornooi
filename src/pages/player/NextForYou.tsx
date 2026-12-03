import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData, useLang, useMe, useT, useToast } from '../../app/context'
import { Pill } from '../../components/ui'
import {
  currentSubscription,
  disablePush,
  enablePush,
  isBrave,
  permission,
  PushFailure,
  pushSupport,
  pushWanted,
  type PushFailureKind,
} from '../../lib/push'
import { nextRoundForGroup, playerGroupId, playerRoundTitle } from '../../shared/compute'

type PushState = 'checking' | 'ios-not-installed' | 'unsupported' | 'denied' | 'on' | 'off'

function usePushState(): [PushState, () => Promise<void>] {
  const [state, setState] = useState<PushState>('checking')
  const refresh = useCallback(async () => {
    const support = pushSupport()
    if (support !== 'ok') {
      setState(support)
      return
    }
    if (permission() === 'denied') {
      setState('denied')
      return
    }
    const sub = permission() === 'granted' && pushWanted() ? await currentSubscription() : null
    setState(sub ? 'on' : 'off')
  }, [])
  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(first)
  }, [refresh])
  return [state, refresh]
}

export function NextForYou() {
  const t = useT()
  const lang = useLang()
  const toast = useToast()
  const { s } = useData()
  const { playerId } = useMe()
  const [pushState, refreshPush] = usePushState()
  const [failure, setFailure] = useState<{ kind: PushFailureKind; detail: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  if (playerId === null) return null

  const groupId = playerGroupId(s, playerId)
  const group = s.groups.find((g) => g.id === groupId)
  const next = nextRoundForGroup(s, groupId)
  const round = 'round' in next ? s.rounds.find((r) => r.id === next.round.id) : undefined
  const notificationsOn = pushState === 'on'

  async function turnOn() {
    if (busy || playerId === null) return
    setBusy(true)
    setFailure(null)
    try {
      await enablePush(playerId, lang)
      toast.success(t('next.pushOnToast'))
    } catch (error) {
      const kind: PushFailureKind = error instanceof PushFailure ? error.kind : 'register'
      setFailure({ kind, detail: error instanceof PushFailure ? error.detail : null })
      toast.error(t('next.pushFailedTitle'))
    } finally {
      setBusy(false)
      await refreshPush()
    }
  }

  async function turnOff() {
    if (busy) return
    setBusy(true)
    try {
      await disablePush()
    } catch {
      // The browser subscription is gone anyway.
    } finally {
      setBusy(false)
      await refreshPush()
    }
  }

  return (
    <section className="card next-card">
      <header className="card-head">
        <h2>{t('next.title')}</h2>
        {group && <Pill tone="accent">{t('next.yourGroup', { group: group.name })}</Pill>}
      </header>
      <div className="next-body">
        {groupId === null ? (
          <p>{t('next.noGroup')}</p>
        ) : next.status === 'round' && round ? (
          <div className="next-round">
            <span className="next-label">{t('next.playNext')}</span>
            <b className="next-round-title">
              {t('common.roundN', { n: round.roundNumber })}: {playerRoundTitle(round)}
            </b>
            <span className="muted">🎱 {round.tableName}</span>
            <Link className="button button-primary" to={`/rounds/${round.id}`}>
              {t('next.goToRound')}
            </Link>
          </div>
        ) : next.status === 'playing' && round ? (
          <div className="next-round">
            <b className="next-round-title">{t('next.playing', { n: round.roundNumber })}</b>
            <Link className="button button-primary" to={`/rounds/${round.id}`}>
              {t('next.openRound')}
            </Link>
          </div>
        ) : next.status === 'wait' ? (
          <p>{notificationsOn ? t('next.waitPush') : t('next.wait')}</p>
        ) : next.status === 'done' ? (
          <p className="next-done">{t('next.done')}</p>
        ) : (
          <p className="muted">{t('next.noRounds')}</p>
        )}
      </div>

      <div className="push-row">
        {pushState === 'ios-not-installed' && <p className="notice notice-info small">📲 {t('next.pushIos')}</p>}
        {pushState === 'unsupported' && <p className="notice small">{t('next.pushUnsupported')}</p>}
        {pushState === 'denied' && (
          <div className="notice notice-warn small">
            <div>
              <b>🔕 {t('next.pushFailedTitle')}</b>
              <p>{t('next.pushBlocked')}</p>
            </div>
          </div>
        )}
        {pushState === 'on' && (
          <div className="row">
            <span className="text-good">🔔 {t('next.pushOn')}</span>
            <button className="button button-secondary button-small" disabled={busy} onClick={() => void turnOff()} type="button">
              {t('next.pushTurnOff')}
            </button>
          </div>
        )}
        {pushState === 'off' && (
          <button className="button button-secondary" disabled={busy} onClick={() => void turnOn()} type="button">
            🔔 {busy ? '…' : t('next.pushTurnOn')}
          </button>
        )}
        {failure && failure.kind !== 'denied' && (
          <div className="notice notice-warn small" role="alert">
            <div className="stack-sm">
              <b>🔕 {t('next.pushFailedTitle')}</b>
              <p>
                {failure.kind === 'dismissed'
                  ? t('next.pushDismissed')
                  : failure.kind === 'server'
                    ? t('next.pushServer')
                    : t('next.pushRegister')}
              </p>
              {failure.kind === 'register' && isBrave() && <p>{t('next.pushBrave')}</p>}
              {failure.detail && <p className="muted">{t('next.pushDetail', { detail: failure.detail })}</p>}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
