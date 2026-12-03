import { useState } from 'react'
import { api, type RoundInput } from '../../lib/api'
import { useAction, useData } from '../../app/context'
import { Field, Modal } from '../../components/ui'
import { effectiveSettings } from '../../shared/compute'
import {
  EXTRA_BALL_LABELS,
  EXTRA_BALL_RULES,
  isRuleKind,
  requiredRoundTextSettings,
  roundOverrides,
  SETTING_RULES,
  targetRequired,
  validateSettings,
  type ExtraBallRule,
} from '../../shared/gameTypes'
import { formatScore, parseScoreInput } from '../../shared/format'
import type { RoundInfo } from '../../shared/model'
import { SettingsEditor, cleanSettings, playTypeSetup } from './AdminCommon'

export default function RoundEditor({ round, onClose }: { round: RoundInfo | null; onClose: () => void }) {
  const { s } = useData()
  const { busy, run } = useAction()
  const gameTypes = [...s.gameTypes].sort((a, b) => a.name.localeCompare(b.name))
  const activeTypes = gameTypes.filter((g) => g.isActive || g.id === round?.gameTypeId)
  const activeTables = [...s.tables]
    .filter((t) => t.isActive || t.id === round?.tableId)
    .sort((a, b) => a.name.localeCompare(b.name))
  const hasResults = round ? s.results.some((r) => r.roundId === round.id) : false

  const initialType = round
    ? s.gameTypes.find((g) => g.id === round.gameTypeId) ?? null
    : activeTypes.find((g) => g.isActive) ?? null
  const [gameTypeId, setGameTypeId] = useState<number | null>(round ? round.gameTypeId : initialType?.id ?? null)
  const [tableId, setTableId] = useState<number | null>(
    round ? (s.tables.some((t) => t.id === round.tableId) ? round.tableId : null) : activeTables.find((t) => t.isActive)?.id ?? null,
  )
  const [extraBallRule, setExtraBallRule] = useState<ExtraBallRule>(round ? round.extraBallRule : initialType?.extraBallDefault ?? 'play')
  const [targetText, setTargetText] = useState(round?.targetScore != null ? formatScore(round.targetScore) : '')
  const [jokerEligible, setJokerEligible] = useState(round ? round.jokerEligible : true)
  const [settings, setSettings] = useState<Record<string, unknown>>(
    round ? effectiveSettings(round) : { ...(initialType?.settings ?? {}) },
  )
  const [notes, setNotes] = useState(round?.notes ?? '')
  const [error, setError] = useState('')

  const gameType = s.gameTypes.find((g) => g.id === gameTypeId) ?? null
  const typeChanged = round !== null && gameTypeId !== round.gameTypeId
  const kind = gameType?.ruleKind ?? round?.ruleKind ?? ''
  const winning = gameType?.winningMethod ?? round?.winningMethod ?? 'highest'
  const playType = gameType?.playType ?? round?.playType ?? 'single'
  const defaults: Record<string, unknown> = round && !typeChanged ? round.typeSettings : gameType?.settings ?? {}
  const needsTarget = targetRequired(kind, winning)
  const extraDefault = round && !typeChanged ? null : gameType?.extraBallDefault ?? null
  const typeDefaultExtra = gameType?.extraBallDefault ?? null
  const jokerCount = round ? s.jokers.filter((j) => j.roundId === round.id).length : 0
  const switchesPlayType = round !== null && playType !== round.playType

  function chooseType(id: number) {
    setGameTypeId(id)
    const next = s.gameTypes.find((g) => g.id === id)
    if (next) {
      setSettings({ ...next.settings })
      setExtraBallRule(next.extraBallDefault)
      if (!targetRequired(next.ruleKind, next.winningMethod)) setTargetText('')
    }
  }

  async function save() {
    setError('')
    if (gameTypeId === null) return setError('Choose a Game Type.')
    if (tableId === null) return setError('Choose a Table.')
    let targetScore: number | null = null
    if (needsTarget) {
      targetScore = parseScoreInput(targetText)
      if (targetScore === null) return setError('Target score: enter a whole, non-negative number.')
    }
    const cleaned = cleanSettings(settings)
    if ('error' in cleaned) return setError(cleaned.error)
    if (!isRuleKind(kind)) return setError('Unknown rule template.')
    const checked = validateSettings(cleaned.settings, kind, false)
    if ('error' in checked) return setError(checked.error)
    for (const key of requiredRoundTextSettings(kind)) {
      const value = checked.settings[key]
      if (typeof value !== 'string' || !value.trim()) {
        return setError(`${SETTING_RULES[kind][key]?.label.en ?? key} is required on the round.`)
      }
    }
    const input: RoundInput = {
      gameTypeId,
      tableId,
      extraBallRule,
      targetScore,
      jokerEligible,
      roundSettings: roundOverrides(kind, defaults, checked.settings),
      notes: notes.trim(),
    }
    const ok = await run(async () => {
      if (round) await api.updateRound(round.id, input)
      else await api.createRound(input)
      return true
    }, round ? `Round ${round.roundNumber} saved` : 'Round added')
    if (ok) onClose()
  }

  return (
    <Modal
      footer={
        <>
          <button className="button button-secondary" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="button button-primary" disabled={busy} onClick={() => void save()} type="button">
            {round ? 'Save round' : 'Add round'}
          </button>
        </>
      }
      onClose={onClose}
      title={round ? `Edit round ${round.roundNumber}` : `Add round ${s.tournament?.nextRoundNumber ?? ''}`}
      wide
    >
      <div className="form-grid">
        <Field
          hint={hasResults ? "The Game Type can't be changed once results exist." : gameType ? playTypeSetup(gameType) : undefined}
          label="Game Type"
        >
          <select disabled={hasResults} onChange={(event) => chooseType(Number(event.target.value))} value={gameTypeId ?? ''}>
            {gameTypeId === null && <option value="">{round ? `${round.gameTypeName} (removed from library)` : '— Choose —'}</option>}
            {activeTypes.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
                {g.isActive ? '' : ' (inactive)'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Table">
          <select onChange={(event) => setTableId(event.target.value ? Number(event.target.value) : null)} value={tableId ?? ''}>
            {tableId === null && <option value="">{round ? `${round.tableName} (removed from library)` : '— Choose —'}</option>}
            {activeTables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.isActive ? '' : ' (inactive)'}
              </option>
            ))}
          </select>
        </Field>
        <Field hint={EXTRA_BALL_LABELS[extraBallRule].description.en} label="Extra balls">
          <select onChange={(event) => setExtraBallRule(event.target.value as ExtraBallRule)} value={extraBallRule}>
            {EXTRA_BALL_RULES.map((rule) => (
              <option key={rule} value={rule}>
                {EXTRA_BALL_LABELS[rule].label.en}
                {rule === (extraDefault ?? typeDefaultExtra) ? ' (default)' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field hint={needsTarget ? 'Required for this Game Type. Separators are allowed.' : 'Not used for this Game Type.'} label="Target score">
          <input
            disabled={!needsTarget}
            inputMode="numeric"
            onChange={(event) => setTargetText(event.target.value)}
            placeholder={needsTarget ? 'e.g. 50.000.000' : ''}
            value={needsTarget ? targetText : ''}
          />
        </Field>
      </div>
      {needsTarget && targetText && parseScoreInput(targetText) !== null && (
        <p className="small muted">Target: {formatScore(parseScoreInput(targetText) as number)}</p>
      )}
      <label className="check">
        <input checked={jokerEligible} onChange={(event) => setJokerEligible(event.target.checked)} type="checkbox" />
        Jokers allowed in this round
      </label>
      {switchesPlayType && (
        <div className="notice notice-warn">
          ⚠ This switches the round between Single-play and Duo. {jokerCount > 0 ? `Its ${jokerCount} Joker row(s) will be returned (deleted).` : 'Any Jokers on it will be returned.'}
        </div>
      )}
      <div className="stack-sm">
        <h3>Round settings</h3>
        <p className="small muted">Pre-filled from the Game Type defaults. Only changed values are stored on the round.</p>
        <SettingsEditor defaults={defaults} idPrefix="round" kind={kind} onChange={setSettings} value={settings} />
      </div>
      <Field hint={`${notes.length}/2000 · visible to players`} label="Notes / instructions">
        <textarea maxLength={2000} onChange={(event) => setNotes(event.target.value)} value={notes} />
      </Field>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}
