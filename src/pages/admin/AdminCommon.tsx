import { useState, type ReactNode } from 'react'
import {
  EXTRA_BALL_LABELS,
  PLAY_TYPE_LABELS,
  SETTING_RULES,
  SETUP_LABELS,
  isRuleKind,
  formatSettingValue,
  type SettingRule,
} from '../../shared/gameTypes'
import type { RoundInfo } from '../../shared/model'

export function AdminPage({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <h1>{title}</h1>
        {actions && <div className="row">{actions}</div>}
      </div>
      <div className="stack">{children}</div>
    </div>
  )
}

export function StatTile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat-tile">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  )
}

export function msToText(ms: unknown): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return ''
  const total = Math.floor(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** Parses "m:ss" (or plain seconds) into milliseconds; null when invalid. */
export function textToMs(text: string): number | null {
  const trimmed = text.trim()
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(trimmed)
  if (match) return (Number(match[1]) * 60 + Number(match[2])) * 1000
  if (/^\d{1,5}$/.test(trimmed)) return Number(trimmed) * 1000
  return null
}

/** m:ss input that keeps its own text while typing. */
function TimeSettingInput({ value, onChange, id }: { value: unknown; onChange: (v: unknown) => void; id: string }) {
  const [text, setText] = useState(() => msToText(value))
  const [lastValue, setLastValue] = useState(value)
  if (value !== lastValue) {
    setLastValue(value)
    if (textToMs(text) !== value) setText(msToText(value))
  }
  return (
    <input
      id={id}
      inputMode="numeric"
      onChange={(event) => {
        setText(event.target.value)
        const ms = textToMs(event.target.value)
        onChange(event.target.value.trim() === '' ? undefined : ms === null ? Number.NaN : ms)
      }}
      placeholder="m:ss"
      value={text}
    />
  )
}

function IntSettingInput({ value, onChange, id, rule }: { value: unknown; onChange: (v: unknown) => void; id: string; rule: { min: number; max: number } }) {
  return (
    <input
      id={id}
      inputMode="numeric"
      max={rule.max}
      min={rule.min}
      onChange={(event) => {
        const raw = event.target.value.trim()
        onChange(raw === '' ? undefined : /^\d+$/.test(raw) ? Number(raw) : Number.NaN)
      }}
      type="number"
      value={typeof value === 'number' && Number.isFinite(value) ? value : ''}
    />
  )
}

function settingHint(rule: SettingRule): string | undefined {
  if (rule.type === 'integer') return `${rule.min}–${rule.max}`
  if (rule.type === 'time') return 'm:ss, 0:01–15:00'
  if (rule.type === 'text') return `Max ${rule.maxLength} characters${rule.requiredOnRound ? ' · required on the round' : ''}`
  return undefined
}

/** Typed inputs for a rule kind's settings. */
export function SettingsEditor({
  kind,
  value,
  onChange,
  defaults,
  idPrefix,
}: {
  kind: string
  value: Record<string, unknown>
  onChange: (next: Record<string, unknown>) => void
  /** When given, values that differ are marked "Round setting". */
  defaults?: Record<string, unknown>
  idPrefix: string
}) {
  if (!isRuleKind(kind)) return null
  const rules = Object.entries(SETTING_RULES[kind])
  if (rules.length === 0) return <p className="muted small">This rule template has no settings.</p>
  const set = (key: string, v: unknown) => {
    const next = { ...value }
    if (v === undefined) delete next[key]
    else next[key] = v
    onChange(next)
  }
  return (
    <div className="form-grid">
      {rules.map(([key, rule]) => {
        const id = `${idPrefix}-${key}`
        const overridden = defaults !== undefined && value[key] !== undefined && value[key] !== '' && defaults[key] !== value[key]
        return (
          <div className="field" key={key}>
            <label className="field-label" htmlFor={id}>
              {rule.label.en} {overridden && <span className="pill pill-accent">Round setting</span>}
            </label>
            {rule.type === 'integer' && <IntSettingInput id={id} onChange={(v) => set(key, v)} rule={rule} value={value[key]} />}
            {rule.type === 'time' && <TimeSettingInput id={id} onChange={(v) => set(key, v)} value={value[key]} />}
            {rule.type === 'boolean' && (
              <select
                id={id}
                onChange={(event) => set(key, event.target.value === '' ? undefined : event.target.value === 'true')}
                value={value[key] === true ? 'true' : value[key] === false ? 'false' : ''}
              >
                <option value="">—</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            )}
            {rule.type === 'enum' && (
              <select id={id} onChange={(event) => set(key, event.target.value || undefined)} value={typeof value[key] === 'string' ? (value[key] as string) : ''}>
                <option value="">—</option>
                {rule.values.map((v) => (
                  <option key={v} value={v}>
                    {rule.valueLabels[v]?.en ?? v}
                  </option>
                ))}
              </select>
            )}
            {rule.type === 'text' &&
              (rule.maxLength > 200 ? (
                <textarea id={id} maxLength={rule.maxLength} onChange={(event) => set(key, event.target.value)} value={typeof value[key] === 'string' ? (value[key] as string) : ''} />
              ) : (
                <input id={id} maxLength={rule.maxLength} onChange={(event) => set(key, event.target.value)} value={typeof value[key] === 'string' ? (value[key] as string) : ''} />
              ))}
            {settingHint(rule) && <span className="field-hint">{settingHint(rule)}</span>}
          </div>
        )
      })}
    </div>
  )
}

/** Settings as "Label: value" text. */
export function settingsSummary(kind: string, settings: Record<string, unknown>): string {
  if (!isRuleKind(kind)) return ''
  return Object.entries(SETTING_RULES[kind])
    .filter(([key]) => settings[key] !== undefined && settings[key] !== '')
    .map(([key, rule]) => `${rule.label.en}: ${formatSettingValue(rule, settings[key], 'en')}`)
    .join(' · ')
}

/** Removes NaN placeholders; returns an error when a field is invalid. */
export function cleanSettings(value: Record<string, unknown>): { settings: Record<string, unknown> } | { error: string } {
  const out: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(value)) {
    if (typeof v === 'number' && Number.isNaN(v)) return { error: `Invalid value for ${key.replace(/_/g, ' ')}.` }
    if (v === undefined) continue
    out[key] = v
  }
  return { settings: out }
}

export function playTypeSetup(round: Pick<RoundInfo, 'playType' | 'tableGameSetup'>): string {
  return `${PLAY_TYPE_LABELS[round.playType].en} · ${SETUP_LABELS[round.tableGameSetup].en}`
}

export function extraBallLabel(rule: keyof typeof EXTRA_BALL_LABELS): string {
  return EXTRA_BALL_LABELS[rule].label.en
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}
