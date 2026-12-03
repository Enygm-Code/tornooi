import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAction, useData, useLang, useSession, useT } from '../app/context'
import { RoundInfoButton } from '../components/RoundInfoCard'
import { resultFor } from '../components/CrossTable'
import { ConfirmDialog, JokerMark, Points, Pill, ProgressBar, Spinner, StatusPill, TeamBadge } from '../components/ui'
import { api, type ResultInput } from '../lib/api'
import {
  capTimeMs,
  failureTimeMs,
  groupHasDummy,
  groupParticipants,
  lookups,
  playerRoundTitle,
  sortedGroups,
  type Participant,
} from '../shared/compute'
import { formatResult, formatScore, formatTime, parseScoreInput } from '../shared/format'
import { EXTRA_BALL_LABELS, PLAY_TYPE_LABELS, SETUP_SHORT, targetRequired } from '../shared/gameTypes'
import type { ResultInfo, RoundInfo, StateSnapshot } from '../shared/model'
import '../styles/score.css'

interface Draft {
  score: string
  min: string
  sec: string
  failure: boolean
}

type Parsed =
  | { state: 'empty' }
  | { state: 'error'; message: string }
  | { state: 'ok'; rawScore: number | null; rawTimeMs: number | null; isFailure: boolean }

interface Prefill {
  participantId: number
  timeMs: number
}

const keyOf = (p: Participant) => `${p.kind}${p.id}`

function draftFrom(round: RoundInfo, result: ResultInfo | undefined): Draft {
  const empty: Draft = { score: '', min: '', sec: '', failure: false }
  if (!result) return empty
  if (round.measurement === 'score') {
    return { ...empty, score: result.rawScore === null ? '' : formatScore(result.rawScore) }
  }
  if (result.isFailure) return { ...empty, failure: true }
  if (result.rawTimeMs === null) return empty
  const total = Math.floor(result.rawTimeMs / 1000)
  return { ...empty, min: String(Math.floor(total / 60)), sec: String(total % 60) }
}

function initialDrafts(s: StateSnapshot, round: RoundInfo, groupId: number, participants: Participant[]) {
  const drafts: Record<string, Draft> = {}
  for (const p of participants) drafts[keyOf(p)] = draftFrom(round, resultFor(s, round.id, groupId, p))
  return drafts
}

export default function ScorePage() {
  const t = useT()
  const { s, loaded } = useData()
  const params = useParams()
  const roundId = Number(params.roundId)
  const groupId = Number(params.groupId)
  const round = s.rounds.find((r) => r.id === roundId)
  const group = s.groups.find((g) => g.id === groupId)
  const rg = round ? lookups(s).roundGroup(round.id, groupId) : undefined

  if (!loaded) return <Spinner label={t('common.loading')} />
  if (!round || !group || !rg) {
    return (
      <div className="card">
        <p>{t('score.notFound')}</p>
      </div>
    )
  }
  return <ScoreEntry groupId={groupId} groupName={group.name} round={round} />
}

function ScoreEntry({ round, groupId, groupName }: { round: RoundInfo; groupId: number; groupName: string }) {
  const t = useT()
  const lang = useLang()
  const { s, c } = useData()
  const { session } = useSession()
  const location = useLocation()
  const navigate = useNavigate()
  const { busy, run } = useAction()
  const isAdminRoute = location.pathname.startsWith('/admin')
  const isAdmin = session.adminAuthenticated
  const status = lookups(s).roundGroup(round.id, groupId)?.status ?? 'not_started'
  const published = s.tournament?.status === 'published'
  const participants = groupParticipants(s, round, groupId)
  const failure = failureTimeMs(round)
  const cap = capTimeMs(round)
  const ranking = c.rankingById.get(round.id)
  const isTarget = targetRequired(round.ruleKind, round.winningMethod)
  const jokers = lookups(s).jokersOf(round.id)

  const [correctingRaw, setCorrecting] = useState(false)
  const correcting = correctingRaw && isAdmin && status === 'confirmed' && round.status === 'active'
  const openForEntry =
    (isAdminRoute ? isAdmin : published) &&
    round.status === 'active' &&
    (status === 'not_started' || status === 'in_progress')
  const editable = openForEntry || correcting

  // Local edits reset only when round, group, status or correction mode changes.
  const resetKey = `${round.id}:${groupId}:${status}:${correcting ? 1 : 0}`
  const prefill = (location.state as { prefill?: Prefill } | null)?.prefill
  const [draftState, setDraftState] = useState<{
    key: string
    drafts: Record<string, Draft>
    prefillConsumed: string | null
    highlight: string | null
  }>({ key: '', drafts: {}, prefillConsumed: null, highlight: null })
  if (draftState.key !== resetKey) {
    const drafts = initialDrafts(s, round, groupId, participants)
    let { prefillConsumed, highlight } = draftState
    if (
      prefill &&
      editable &&
      round.measurement === 'time' &&
      prefillConsumed !== location.key
    ) {
      const target = participants.find((p) => p.id === prefill.participantId)
      if (target) {
        const total = Math.floor(prefill.timeMs / 1000)
        drafts[keyOf(target)] = { score: '', min: String(Math.floor(total / 60)), sec: String(total % 60), failure: false }
        highlight = keyOf(target)
      }
      prefillConsumed = location.key
    }
    setDraftState({ key: resetKey, drafts, prefillConsumed, highlight })
  }
  const drafts = draftState.key === resetKey ? draftState.drafts : initialDrafts(s, round, groupId, participants)

  const [dialog, setDialog] = useState<null | 'confirm' | 'correct' | 'reopen' | 'cancel' | 'restore'>(null)
  const [success, setSuccess] = useState(false)
  useEffect(() => {
    if (!success) return
    const timer = window.setTimeout(() => setSuccess(false), 2500)
    return () => window.clearTimeout(timer)
  }, [success])

  function parse(d: Draft | undefined): Parsed {
    if (!d) return { state: 'empty' }
    if (round.measurement === 'score') {
      if (!d.score.trim()) return { state: 'empty' }
      const value = parseScoreInput(d.score)
      return value === null
        ? { state: 'error', message: t('score.errScore') }
        : { state: 'ok', rawScore: value, rawTimeMs: null, isFailure: false }
    }
    if (d.failure) return { state: 'ok', rawScore: null, rawTimeMs: failure, isFailure: true }
    if (!d.min.trim() && !d.sec.trim()) return { state: 'empty' }
    const min = d.min.trim() === '' ? 0 : Number(d.min.trim())
    const sec = d.sec.trim() === '' ? 0 : Number(d.sec.trim())
    if (!/^\d*$/.test(d.min.trim()) || !/^\d*$/.test(d.sec.trim()) || !Number.isSafeInteger(min) || sec > 59) {
      return { state: 'error', message: t('score.errTime') }
    }
    const ms = (min * 60 + sec) * 1000
    if (ms > cap) return { state: 'error', message: t('score.errMax', { max: formatTime(cap) }) }
    return { state: 'ok', rawScore: null, rawTimeMs: ms, isFailure: false }
  }

  const rows = participants.map((p) => {
    const parsed = parse(drafts[keyOf(p)])
    const existing = resultFor(s, round.id, groupId, p)
    return { p, parsed, existing }
  })
  const okCount = editable
    ? rows.filter((r) => r.parsed.state === 'ok').length
    : rows.filter((r) => r.existing).length
  const hasErrors = rows.some((r) => r.parsed.state === 'error')
  const complete = participants.length > 0 && rows.every((r) => r.parsed.state === 'ok')

  function inputs(): ResultInput[] {
    return rows.flatMap(({ p, parsed, existing }) => {
      if (parsed.state !== 'ok') return []
      return [
        {
          playerId: p.kind === 'player' ? p.id : null,
          teamId: p.kind === 'team' ? p.id : null,
          rawScore: parsed.rawScore,
          rawTimeMs: parsed.rawTimeMs,
          isFailure: parsed.isFailure,
          notes: existing?.notes ?? null,
        },
      ]
    })
  }

  function update(key: string, patch: Partial<Draft>) {
    setDraftState((current) => ({
      ...current,
      drafts: { ...current.drafts, [key]: { ...(current.drafts[key] ?? { score: '', min: '', sec: '', failure: false }), ...patch } },
    }))
  }

  async function saveDraft() {
    if (hasErrors) return
    await run(() => api.saveScores(round.id, groupId, inputs()), t('score.saved'))
  }

  async function confirmResults() {
    const ok = await run(() => api.confirmScores(round.id, groupId, inputs()))
    setDialog(null)
    if (ok) setSuccess(true)
  }

  async function saveCorrection() {
    const ok = await run(() => api.correctScores(round.id, groupId, inputs()), t('score.corrected'))
    setDialog(null)
    if (ok) setCorrecting(false)
  }

  async function adminAction(kind: 'reopen' | 'cancel' | 'restore') {
    const action =
      kind === 'reopen'
        ? () => api.reopenGroup(round.id, groupId)
        : kind === 'cancel'
          ? () => api.cancelGroup(round.id, groupId)
          : () => api.restoreGroup(round.id, groupId)
    const message = kind === 'reopen' ? t('score.reopened') : kind === 'cancel' ? t('score.groupCancelled') : t('score.groupRestored')
    await run(action, message)
    setDialog(null)
  }

  const title = isAdminRoute ? round.gameTypeName : playerRoundTitle(round)
  const basePath = isAdminRoute ? '/admin/score' : '/rounds'
  const otherGroups = sortedGroups(s.groups).filter((g) => g.id !== groupId && lookups(s).roundGroup(round.id, g.id))
  const pointsFor = (p: Participant) => ranking?.entries.find((e) => e.kind === p.kind && e.id === p.id)
  const valueText = (parsed: Parsed) =>
    parsed.state !== 'ok'
      ? '—'
      : formatResult(round.measurement, round.measurement === 'time' ? parsed.rawTimeMs : parsed.rawScore, parsed.isFailure)

  let readonlyNote: string | null = null
  if (!editable) {
    if (!isAdminRoute && !published) readonlyNote = t('score.readonlyNotPublished')
    else if (round.status === 'cancelled') readonlyNote = t('score.readonlyRoundCancelled')
    else if (status === 'confirmed') readonlyNote = t('score.readonlyConfirmed')
    else if (status === 'cancelled') readonlyNote = t('score.readonlyGroupCancelled')
  }
  // Player pages show no score entry before publishing, even for an admin.
  const hideValues = !isAdminRoute && !published

  return (
    <div className="stack score-page">
      <Link className="score-back" to={isAdminRoute ? '/admin/tournament/overview' : `/rounds/${round.id}`}>
        {isAdminRoute ? t('score.backAdmin') : t('score.back')}
      </Link>
      <header className="card score-header">
        <div className="row-between">
          <h1>
            {t('ri.title', { n: round.roundNumber, title })} — {groupName}
          </h1>
          <div className="row">
            <StatusPill status={status} />
            <RoundInfoButton label={t('ri.info')} round={round} />
          </div>
        </div>
        <p className="muted score-meta">
          {round.gameTypeName} · {round.tableName} · {PLAY_TYPE_LABELS[round.playType][lang]} ·{' '}
          {SETUP_SHORT[round.tableGameSetup]} · {t('score.extraBalls', { value: EXTRA_BALL_LABELS[round.extraBallRule].label[lang] })}
          {round.targetScore !== null && <> · <span className="accent-text">{t('score.target', { value: formatScore(round.targetScore) })}</span></>}
        </p>
        {round.notes.trim() && <p className="score-notes">{round.notes}</p>}
      </header>

      {readonlyNote && <div className={`notice ${status === 'confirmed' ? 'notice-good' : 'notice-warn'}`}>{readonlyNote}</div>}
      {correcting && <div className="notice notice-warn">{t('score.correcting')}</div>}

      {!hideValues && (
        <section className="card">
          {participants.length === 0 ? (
            <p className="muted">{t('score.noParticipants')}</p>
          ) : (
            <div className="table-wrap">
              <table className="data score-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{round.playType === 'duo' ? t('common.team') : t('common.player')}</th>
                    <th>
                      {round.measurement === 'time'
                        ? t('score.colTime')
                        : isTarget
                          ? t('score.colFinalScore')
                          : t('score.colScore')}
                    </th>
                    {round.measurement === 'time' && <th>{t('score.colNotAchieved')}</th>}
                    {status === 'confirmed' && <th className="num">{t('score.colPoints')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ p, parsed }, index) => {
                    const key = keyOf(p)
                    const draft = drafts[key] ?? { score: '', min: '', sec: '', failure: false }
                    const joker = jokers.some((j) => p.playerIds.includes(j.playerId) && (p.kind === 'player' || j.teamId !== null))
                    const entry = pointsFor(p)
                    const highlighted = draftState.highlight === key && editable
                    return (
                      <tr className={highlighted ? 'highlight' : undefined} key={key}>
                        <td className="num">{index + 1}</td>
                        <td>
                          <Who p={p} s={s} />
                          {joker && (
                            <span className="score-joker">
                              <JokerMark /> {t('common.joker')}
                            </span>
                          )}
                          {highlighted && <div className="small accent-text">{t('score.stopwatchRow')}</div>}
                        </td>
                        <td>
                          {!editable ? (
                            <b>{valueText(parsed)}</b>
                          ) : round.measurement === 'score' ? (
                            <div className="score-input">
                              <input
                                aria-invalid={parsed.state === 'error'}
                                aria-label={t('score.colScore')}
                                inputMode="numeric"
                                onChange={(event) => update(key, { score: event.target.value })}
                                type="text"
                                value={draft.score}
                              />
                              {parsed.state === 'ok' && parsed.rawScore !== null && (
                                <span className="muted small">
                                  {formatScore(parsed.rawScore)}
                                  {round.winningMethod === 'closest' &&
                                    ` · ${t('score.distance', {
                                      value: formatScore(Math.abs(parsed.rawScore - (round.targetScore ?? 0))),
                                    })}`}
                                </span>
                              )}
                              {parsed.state === 'error' && <span className="field-error">{parsed.message}</span>}
                            </div>
                          ) : (
                            <div className="score-input">
                              <div className="time-fields">
                                <input
                                  aria-label={t('score.minutes')}
                                  disabled={draft.failure}
                                  inputMode="numeric"
                                  onChange={(event) => update(key, { min: event.target.value })}
                                  type="text"
                                  value={draft.failure ? '' : draft.min}
                                />
                                <span>:</span>
                                <input
                                  aria-label={t('score.seconds')}
                                  disabled={draft.failure}
                                  inputMode="numeric"
                                  onChange={(event) => update(key, { sec: event.target.value })}
                                  type="text"
                                  value={draft.failure ? '' : draft.sec}
                                />
                              </div>
                              {draft.failure && (
                                <span className="muted small">{t('score.notAchievedStored', { time: formatTime(failure) })}</span>
                              )}
                              {parsed.state === 'error' && <span className="field-error">{parsed.message}</span>}
                            </div>
                          )}
                        </td>
                        {round.measurement === 'time' && (
                          <td>
                            <label className="check">
                              <input
                                checked={draft.failure}
                                disabled={!editable}
                                onChange={(event) => update(key, { failure: event.target.checked })}
                                type="checkbox"
                              />
                              <span className="sr-only">{t('score.colNotAchieved')}</span>
                            </label>
                          </td>
                        )}
                        {status === 'confirmed' && (
                          <td className="num">
                            <Points joker={entry?.joker} value={entry?.points ?? null} />
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {groupHasDummy(s, groupId) && <p className="notice score-dummies">{t('score.dummies')}</p>}
          <div className="score-progress">
            <span className="small muted">{t('score.progress', { x: okCount, y: participants.length })}</span>
            <ProgressBar max={participants.length} value={okCount} />
          </div>
          {openForEntry && (
            <div className="form-actions">
              <button className="button button-secondary" disabled={busy || hasErrors} onClick={() => void saveDraft()} type="button">
                {t('score.save')}
              </button>
              <button
                className="button button-good"
                disabled={busy || !complete}
                onClick={() => setDialog('confirm')}
                title={hasErrors ? t('score.fixErrors') : undefined}
                type="button"
              >
                {t('score.confirm')}
              </button>
            </div>
          )}
          {correcting && (
            <div className="form-actions">
              <button className="button button-secondary" onClick={() => setCorrecting(false)} type="button">
                {t('score.stopCorrect')}
              </button>
              <button className="button button-danger" disabled={busy || !complete} onClick={() => setDialog('correct')} type="button">
                {t('score.saveCorrection')}
              </button>
            </div>
          )}
        </section>
      )}

      {isAdmin && (
        <section className="card score-admin">
          <div className="row">
            <Pill tone="accent">{t('score.adminTools')}</Pill>
            {status === 'confirmed' && round.status === 'active' && (
              <>
                <button className="button button-secondary button-small" disabled={busy} onClick={() => setDialog('reopen')} type="button">
                  {t('score.reopen')}
                </button>
                {!correcting && (
                  <button className="button button-secondary button-small" disabled={busy} onClick={() => setCorrecting(true)} type="button">
                    {t('score.correct')}
                  </button>
                )}
              </>
            )}
            {status !== 'cancelled' && round.status === 'active' && (
              <button className="button button-danger button-small" disabled={busy} onClick={() => setDialog('cancel')} type="button">
                {t('score.cancelGroup')}
              </button>
            )}
            {status === 'cancelled' && (
              <button className="button button-secondary button-small" disabled={busy} onClick={() => setDialog('restore')} type="button">
                {t('score.restoreGroup')}
              </button>
            )}
          </div>
          {otherGroups.length > 0 && (
            <div className="row score-jump">
              <span className="small muted">{t('score.otherGroups')}:</span>
              {otherGroups.map((g) => (
                <button
                  className="button button-ghost button-small"
                  key={g.id}
                  onClick={() => navigate(`${basePath}/${isAdminRoute ? `${round.id}/${g.id}` : `${round.id}/score/${g.id}`}`)}
                  type="button"
                >
                  {g.name}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {dialog === 'confirm' && (
        <ConfirmDialog
          busy={busy}
          cancelLabel={t('common.cancel')}
          confirmLabel={t('score.confirmButton')}
          onCancel={() => setDialog(null)}
          onConfirm={() => void confirmResults()}
          title={t('score.confirmTitle')}
        >
          <p>{t('score.confirmBody')}</p>
          <ValueList rows={rows} s={s} valueText={valueText} />
        </ConfirmDialog>
      )}
      {dialog === 'correct' && (
        <ConfirmDialog
          busy={busy}
          cancelLabel={t('common.cancel')}
          confirmLabel={t('score.saveCorrection')}
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => void saveCorrection()}
          title={t('score.correctTitle')}
        >
          <p>{t('score.correctBody')}</p>
          <ValueList rows={rows} s={s} valueText={valueText} />
        </ConfirmDialog>
      )}
      {dialog === 'reopen' && (
        <ConfirmDialog
          busy={busy}
          cancelLabel={t('common.cancel')}
          confirmLabel={t('score.reopen')}
          onCancel={() => setDialog(null)}
          onConfirm={() => void adminAction('reopen')}
          title={t('score.reopenTitle')}
        >
          <p>{t('score.reopenBody')}</p>
        </ConfirmDialog>
      )}
      {dialog === 'cancel' && (
        <ConfirmDialog
          busy={busy}
          cancelLabel={t('common.cancel')}
          confirmLabel={t('score.cancelGroup')}
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => void adminAction('cancel')}
          title={t('score.cancelGroupTitle')}
        >
          <p>{t('score.cancelGroupBody')}</p>
        </ConfirmDialog>
      )}
      {dialog === 'restore' && (
        <ConfirmDialog
          busy={busy}
          cancelLabel={t('common.cancel')}
          confirmLabel={t('score.restoreGroup')}
          onCancel={() => setDialog(null)}
          onConfirm={() => void adminAction('restore')}
          title={t('score.restoreGroupTitle')}
        >
          <p>{t('score.restoreGroupBody')}</p>
        </ConfirmDialog>
      )}

      {success && (
        <div aria-live="assertive" className="score-success" onClick={() => setSuccess(false)} role="status">
          <div className="score-success-card">
            <span aria-hidden="true" className="score-success-check">
              ✓
            </span>
            <h2>{t('score.successTitle')}</h2>
            <p>{t('score.successBody')}</p>
          </div>
        </div>
      )}
    </div>
  )
}

function Who({ p, s }: { p: Participant; s: StateSnapshot }) {
  const l = lookups(s)
  const team = p.teamId !== null ? l.teamById.get(p.teamId) : undefined
  if (p.kind === 'team') {
    return (
      <span className="team-with-members">
        <TeamBadge team={team} />
        <span className="team-members">{p.playerIds.map((id) => l.playerById.get(id)?.name ?? '').join(' & ')}</span>
      </span>
    )
  }
  return (
    <span className="row score-who">
      {team && <TeamBadge showName={false} size="sm" team={team} />}
      <b>{l.playerById.get(p.id)?.name}</b>
    </span>
  )
}

function ValueList({
  rows,
  s,
  valueText,
}: {
  rows: { p: Participant; parsed: Parsed }[]
  s: StateSnapshot
  valueText: (parsed: Parsed) => string
}) {
  const l = lookups(s)
  return (
    <ul className="score-confirm-list">
      {rows.map(({ p, parsed }) => (
        <li key={keyOf(p)}>
          <span>
            {p.kind === 'team'
              ? `${l.teamById.get(p.id)?.name ?? ''} (${p.playerIds.map((id) => l.playerById.get(id)?.name ?? '').join(' & ')})`
              : l.playerById.get(p.id)?.name}
          </span>
          <b>{valueText(parsed)}</b>
        </li>
      ))}
    </ul>
  )
}
