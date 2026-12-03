import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { getIconGlyph, ICON_CATALOG } from '../shared/iconCatalog'
import { formatPoints, medal } from '../shared/format'
import type { GroupStatus, PlayerInfo, TeamInfo } from '../shared/model'
import { useT } from '../app/context'

// ------------------------------------------------------------------ icons

/** An icon key as an emoji (unknown → 🎱). */
export function Glyph({ iconKey, className }: { iconKey: string | null | undefined; className?: string }) {
  return (
    <span aria-hidden="true" className={`glyph ${className ?? ''}`}>
      {getIconGlyph(iconKey ?? 'pinball')}
    </span>
  )
}

/** Coloured team badge: icon on the team colour plus the team name. */
export function TeamBadge({
  team,
  showName = true,
  size = 'md',
}: {
  team: Pick<TeamInfo, 'name' | 'colorHex' | 'iconKey' | 'isDummy'> | undefined | null
  showName?: boolean
  size?: 'sm' | 'md' | 'lg'
}) {
  if (!team) return null
  return (
    <span className={`team-badge team-badge-${size}${team.isDummy ? ' team-badge-dummy' : ''}`}>
      <span className="team-badge-icon" style={{ background: team.colorHex }}>
        {getIconGlyph(team.iconKey)}
      </span>
      {showName && <span className="team-badge-name">{team.name}</span>}
    </span>
  )
}

/** Team badge with the member names underneath ("Ann & Bob"). */
export function TeamWithMembers({
  team,
  players,
  highlightPlayerId,
}: {
  team: TeamInfo | undefined
  players: readonly PlayerInfo[]
  highlightPlayerId?: number | null
}) {
  if (!team) return null
  const names = team.memberIds.map((id) => players.find((p) => p.id === id)).filter((p): p is PlayerInfo => !!p)
  return (
    <span className="team-with-members">
      <TeamBadge team={team} />
      {names.length > 0 && (
        <span className="team-members">
          {names.map((p, index) => (
            <span key={p.id} className={p.id === highlightPlayerId ? 'me' : undefined}>
              {index > 0 && ' & '}
              {p.name}
            </span>
          ))}
        </span>
      )}
    </span>
  )
}

// ------------------------------------------------------------------ points & ranks

/** Tournament points; Joker-boosted points are circled with a tooltip. */
export function Points({ value, joker, suffix }: { value: number | null | undefined; joker?: boolean; suffix?: string }) {
  const t = useT()
  if (value === null || value === undefined) return <span className="points muted">—</span>
  const text = `${formatPoints(value)}${suffix ? ` ${suffix}` : ''}`
  if (!joker) return <span className="points">{text}</span>
  return (
    <span className="points points-joker" title={t('common.jokerTooltip')}>
      {text}
    </span>
  )
}

/** 🥇🥈🥉 for 1–3, otherwise the number. */
export function RankCell({ rank }: { rank: number | null | undefined }) {
  if (rank === null || rank === undefined) return <span className="rank-cell muted">—</span>
  const m = medal(rank)
  return <span className={`rank-cell rank-${rank}`}>{m || rank}</span>
}

export function JokerMark({ title }: { title?: string }) {
  return (
    <span aria-label="Joker" className="joker-mark" role="img" title={title ?? 'Joker'}>
      🃏
    </span>
  )
}

// ------------------------------------------------------------------ pills & bars

export function Pill({
  tone = 'neutral',
  children,
  filled,
  title,
}: {
  tone?: 'neutral' | 'good' | 'bad' | 'warn' | 'info' | 'accent' | 'muted'
  children: ReactNode
  filled?: boolean
  title?: string
}) {
  return (
    <span className={`pill pill-${tone}${filled ? ' pill-filled' : ''}`} title={title}>
      {children}
    </span>
  )
}

const STATUS_TONE: Record<GroupStatus, 'muted' | 'warn' | 'good' | 'bad'> = {
  not_started: 'muted',
  in_progress: 'warn',
  confirmed: 'good',
  cancelled: 'bad',
}

/** Group status pill (labels translated on player pages). */
export function StatusPill({ status }: { status: GroupStatus }) {
  const t = useT()
  return <Pill tone={STATUS_TONE[status]}>{t(`status.${status}`)}</Pill>
}

export function ProgressBar({ value, max, label }: { value: number; max: number; label?: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0
  return (
    <div aria-label={label} aria-valuemax={max} aria-valuemin={0} aria-valuenow={value} className="progress" role="progressbar">
      <span style={{ width: `${pct}%` }} />
    </div>
  )
}

// ------------------------------------------------------------------ layout bits

export function Card({
  title,
  actions,
  children,
  className,
}: {
  title?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || actions) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

export function EmptyState({ icon = '🎱', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <span aria-hidden="true" className="empty-icon">
        {icon}
      </span>
      <p className="empty-title">{title}</p>
      {children && <div className="empty-body">{children}</div>}
    </div>
  )
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: readonly { value: T; label: ReactNode }[]
  value: T
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div aria-label={label} className="tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          aria-selected={tab.value === value}
          className={`tab${tab.value === value ? ' active' : ''}`}
          key={tab.value}
          onClick={() => onChange(tab.value)}
          role="tab"
          type="button"
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ dialogs

/**
 * Accessible modal: closes with Escape or a backdrop click, moves focus inside
 * and restores it afterwards.
 */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const node = ref.current
    const focusable = node?.querySelector<HTMLElement>(
      'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    )
    ;(focusable ?? node)?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseRef.current()
      }
      if (event.key === 'Tab' && node) {
        const items = [...node.querySelectorAll<HTMLElement>(
          'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        )]
        if (items.length === 0) return
        const first = items[0]
        const last = items[items.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [])
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        aria-labelledby={titleId}
        aria-modal="true"
        className={`modal${wide ? ' modal-wide' : ''}`}
        ref={ref}
        role="dialog"
        tabIndex={-1}
      >
        <header className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button aria-label="Close" className="icon-button" onClick={onClose} type="button">
            ✕
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  )
}

/**
 * Confirmation dialog. With `typeToConfirm`, the confirm button is only enabled
 * once the user typed that exact text.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger,
  typeToConfirm,
  busy,
  onConfirm,
  onCancel,
}: {
  title: ReactNode
  children?: ReactNode
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  typeToConfirm?: string
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const [typed, setTyped] = useState('')
  const inputId = useId()
  const ok = !typeToConfirm || typed === typeToConfirm
  return (
    <Modal
      footer={
        <>
          <button className="button button-secondary" onClick={onCancel} type="button">
            {cancelLabel}
          </button>
          <button
            className={`button ${danger ? 'button-danger' : 'button-primary'}`}
            disabled={!ok || busy}
            onClick={onConfirm}
            type="button"
          >
            {busy ? '…' : confirmLabel}
          </button>
        </>
      }
      onClose={onCancel}
      title={title}
    >
      {children}
      {typeToConfirm && (
        <div className="field">
          <label htmlFor={inputId}>
            Type <b>{typeToConfirm}</b> to confirm
          </label>
          <input
            autoComplete="off"
            id={inputId}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && ok && !busy) onConfirm()
            }}
            value={typed}
          />
        </div>
      )}
    </Modal>
  )
}

// ------------------------------------------------------------------ icon picker

/** 19 category tabs and a grid of emoji buttons (Appendix B). */
export function IconPicker({
  value,
  onPick,
  onClose,
  title = 'Choose an icon',
}: {
  value: string | null
  onPick: (key: string) => void
  onClose: () => void
  title?: string
}) {
  const initial = Math.max(
    0,
    ICON_CATALOG.findIndex((category) => category.icons.some((icon) => icon.key === value)),
  )
  const [category, setCategory] = useState(initial)
  return (
    <Modal onClose={onClose} title={title} wide>
      <div className="icon-tabs" role="tablist">
        {ICON_CATALOG.map((cat, index) => (
          <button
            aria-selected={index === category}
            className={`tab${index === category ? ' active' : ''}`}
            key={cat.name}
            onClick={() => setCategory(index)}
            role="tab"
            type="button"
          >
            {cat.icons[0]?.glyph} {cat.name}
          </button>
        ))}
      </div>
      <div className="icon-grid">
        {ICON_CATALOG[category].icons.map((icon) => (
          <button
            aria-label={icon.key}
            aria-pressed={icon.key === value}
            className={`icon-choice${icon.key === value ? ' selected' : ''}`}
            key={icon.key}
            onClick={() => onPick(icon.key)}
            title={icon.key}
            type="button"
          >
            {icon.glyph}
          </button>
        ))}
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ forms

export function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </label>
  )
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="spinner" role="status">
      <span className="spinner-dot" aria-hidden="true" />
      {label}
    </div>
  )
}
