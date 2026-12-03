import { useState } from 'react'
import { api, type GameTypeInput } from '../../lib/api'
import { useAction } from '../../app/context'
import { Field, Modal } from '../../components/ui'
import {
  DEFAULT_SETTINGS,
  EXTRA_BALL_LABELS,
  EXTRA_BALL_RULES,
  MEASUREMENTS,
  MEASUREMENT_LABELS,
  PLAY_TYPES,
  PLAY_TYPE_LABELS,
  RULE_KINDS,
  RULE_KIND_LABELS,
  SETUP_LABELS,
  TABLE_SETUPS,
  WINNING_METHODS,
  WINNING_METHOD_LABELS,
  isRuleKind,
  templateFor,
  validateSettings,
  type RuleKind,
} from '../../shared/gameTypes'
import type { GameTypeLibraryInfo } from '../../shared/model'
import { SettingsEditor, cleanSettings } from './AdminCommon'

function fromTemplate(kind: RuleKind): GameTypeInput {
  const template = templateFor(kind)
  return {
    name: template?.name ?? '',
    shortDescription: template?.shortDescription ?? '',
    shortDescriptionNl: template?.shortDescriptionNl ?? '',
    ruleKind: kind,
    isActive: true,
    playType: template?.playType ?? 'single',
    tableGameSetup: template?.tableGameSetup ?? 'four_player',
    measurement: template?.measurement ?? 'score',
    winningMethod: template?.winningMethod ?? 'highest',
    extraBallDefault: template?.extraBallDefault ?? 'play',
    settings: { ...DEFAULT_SETTINGS[kind] },
  }
}

export default function GameTypeEditor({ gameType, onClose }: { gameType: GameTypeLibraryInfo | null; onClose: () => void }) {
  const { busy, run } = useAction()
  const [draft, setDraft] = useState<GameTypeInput>(() =>
    gameType
      ? {
          name: gameType.name,
          shortDescription: gameType.shortDescription,
          shortDescriptionNl: gameType.shortDescriptionNl,
          ruleKind: gameType.ruleKind,
          isActive: gameType.isActive,
          playType: gameType.playType,
          tableGameSetup: gameType.tableGameSetup,
          measurement: gameType.measurement,
          winningMethod: gameType.winningMethod,
          extraBallDefault: gameType.extraBallDefault,
          settings: { ...gameType.settings },
        }
      : fromTemplate('one_ball'),
  )
  const [error, setError] = useState('')
  const set = <K extends keyof GameTypeInput>(key: K, value: GameTypeInput[K]) => setDraft((d) => ({ ...d, [key]: value }))

  function chooseTemplate(kind: string) {
    if (!isRuleKind(kind)) return
    if (gameType) {
      // Editing: switch the template but keep the descriptive fields.
      setDraft((d) => ({ ...d, ruleKind: kind, settings: { ...DEFAULT_SETTINGS[kind] } }))
    } else {
      setDraft(fromTemplate(kind))
    }
  }

  async function save() {
    setError('')
    if (!draft.name.trim()) return setError('Name is required.')
    if (!draft.shortDescription.trim()) return setError('Short description is required.')
    if (draft.winningMethod === 'closest' && draft.measurement !== 'score') {
      return setError('"Closest" requires the Score measurement (and a target per round).')
    }
    if (!isRuleKind(draft.ruleKind)) return setError('Choose a rule template.')
    const cleaned = cleanSettings(draft.settings)
    if ('error' in cleaned) return setError(cleaned.error)
    const checked = validateSettings(cleaned.settings, draft.ruleKind, true)
    if ('error' in checked) return setError(checked.error)
    const input: GameTypeInput = {
      ...draft,
      name: draft.name.trim(),
      shortDescription: draft.shortDescription.trim(),
      shortDescriptionNl: draft.shortDescriptionNl.trim(),
      settings: checked.settings,
    }
    const ok = await run(async () => {
      if (gameType) await api.updateGameType(gameType.id, input)
      else await api.createGameType(input)
      return true
    }, gameType ? 'Game Type saved' : 'Game Type added')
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
            {gameType ? 'Save Game Type' : 'Add Game Type'}
          </button>
        </>
      }
      onClose={onClose}
      title={gameType ? `Edit ${gameType.name}` : 'Add Game Type'}
      wide
    >
      {gameType && <p className="small muted">Edits only apply to new rounds; existing rounds keep their snapshot.</p>}
      <div className="form-grid">
        <Field hint={gameType ? undefined : 'Choosing a template pre-fills every field.'} label="Rule template">
          <select onChange={(event) => chooseTemplate(event.target.value)} value={draft.ruleKind}>
            {RULE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {RULE_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </Field>
        <Field hint="Max 80 characters, unique." label="Name">
          <input maxLength={80} onChange={(event) => set('name', event.target.value)} value={draft.name} />
        </Field>
        <Field label="Play type">
          <select onChange={(event) => set('playType', event.target.value as GameTypeInput['playType'])} value={draft.playType}>
            {PLAY_TYPES.map((v) => (
              <option key={v} value={v}>
                {PLAY_TYPE_LABELS[v].en}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Table game setup">
          <select onChange={(event) => set('tableGameSetup', event.target.value as GameTypeInput['tableGameSetup'])} value={draft.tableGameSetup}>
            {TABLE_SETUPS.map((v) => (
              <option key={v} value={v}>
                {SETUP_LABELS[v].en}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Measurement">
          <select onChange={(event) => set('measurement', event.target.value as GameTypeInput['measurement'])} value={draft.measurement}>
            {MEASUREMENTS.map((v) => (
              <option key={v} value={v}>
                {MEASUREMENT_LABELS[v].en}
              </option>
            ))}
          </select>
        </Field>
        <Field hint={draft.winningMethod === 'closest' ? 'Requires Score and a target per round.' : undefined} label="Winning method">
          <select onChange={(event) => set('winningMethod', event.target.value as GameTypeInput['winningMethod'])} value={draft.winningMethod}>
            {WINNING_METHODS.map((v) => (
              <option key={v} value={v}>
                {WINNING_METHOD_LABELS[v].en}
              </option>
            ))}
          </select>
        </Field>
        <Field hint={EXTRA_BALL_LABELS[draft.extraBallDefault].description.en} label="Extra balls (default)">
          <select onChange={(event) => set('extraBallDefault', event.target.value as GameTypeInput['extraBallDefault'])} value={draft.extraBallDefault}>
            {EXTRA_BALL_RULES.map((v) => (
              <option key={v} value={v}>
                {EXTRA_BALL_LABELS[v].label.en}
              </option>
            ))}
          </select>
        </Field>
        <label className="check" style={{ alignSelf: 'end' }}>
          <input checked={draft.isActive} onChange={(event) => set('isActive', event.target.checked)} type="checkbox" />
          Active
        </label>
      </div>
      <Field hint={`${draft.shortDescription.length}/300 · required`} label="Short description">
        <textarea maxLength={300} onChange={(event) => set('shortDescription', event.target.value)} value={draft.shortDescription} />
      </Field>
      <Field hint="Optional. Empty means the English description is shown." label="Dutch short description">
        <textarea maxLength={300} onChange={(event) => set('shortDescriptionNl', event.target.value)} value={draft.shortDescriptionNl} />
      </Field>
      <div className="stack-sm">
        <h3>Default settings</h3>
        <SettingsEditor idPrefix="gt" kind={draft.ruleKind} onChange={(next) => set('settings', next)} value={draft.settings} />
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}
