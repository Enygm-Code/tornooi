import { useState } from 'react'
import { useData, useLang, useT } from '../app/context'
import { effectiveSettings, gameTypeDescription, playerRoundTitle } from '../shared/compute'
import { formatScore } from '../shared/format'
import {
  EXTRA_BALL_LABELS,
  formatSettingValue,
  howToPlay,
  isRuleKind,
  MEASUREMENT_LABELS,
  PLAY_TYPE_LABELS,
  SETTING_RULES,
  SETUP_ICONS,
  SETUP_LABELS,
  WINNING_METHOD_LABELS,
} from '../shared/gameTypes'
import type { RoundInfo } from '../shared/model'
import { Modal, Pill } from './ui'
import '../styles/score.css'

/** The round information card (9, on admin and player screens). */
export function RoundInfoCard({ round, playerId }: { round: RoundInfo; playerId?: number | null }) {
  const t = useT()
  const lang = useLang()
  const { s } = useData()
  const effective = effectiveSettings(round)
  const rules = isRuleKind(round.ruleKind) ? SETTING_RULES[round.ruleKind] : {}
  const settingRows = Object.entries(rules).filter(
    ([key, rule]) => !(rule.type === 'text' && key === 'instructions'),
  )
  const jokers = s.jokers.filter((j) => j.roundId === round.id)
  const bullets =
    round.ruleKind === 'custom'
      ? typeof effective.instructions === 'string' && effective.instructions.trim()
        ? effective.instructions.split(/\n+/).filter((line) => line.trim())
        : []
      : howToPlay(round.ruleKind, lang)
  const extra = EXTRA_BALL_LABELS[round.extraBallRule]
  const description = gameTypeDescription(round, lang)

  return (
    <div className="round-info">
      <h3 className="round-info-title">
        {t('ri.title', { n: round.roundNumber, title: playerRoundTitle(round) })}
      </h3>
      {round.status === 'cancelled' && (
        <div className="notice notice-bad" role="alert">
          {t('ri.cancelled')}
        </div>
      )}
      <dl className="round-info-list">
        <dt>{t('ri.gameType')}</dt>
        <dd>
          <b>{round.gameTypeName}</b>
          {description && <span className="round-info-desc">{description}</span>}
        </dd>
        <dt>{t('ri.table')}</dt>
        <dd>{round.tableName}</dd>
        <dt>{t('ri.playType')}</dt>
        <dd>{PLAY_TYPE_LABELS[round.playType][lang]}</dd>
        <dt>{t('ri.setup')}</dt>
        <dd>
          <span aria-hidden="true">{SETUP_ICONS[round.tableGameSetup]}</span> {SETUP_LABELS[round.tableGameSetup][lang]}
        </dd>
        <dt>{t('ri.measurement')}</dt>
        <dd>{MEASUREMENT_LABELS[round.measurement][lang]}</dd>
        <dt>{t('ri.winning')}</dt>
        <dd>{WINNING_METHOD_LABELS[round.winningMethod][lang]}</dd>
        {round.targetScore !== null && (
          <>
            <dt>{t('ri.target')}</dt>
            <dd className="accent-text">{formatScore(round.targetScore)}</dd>
          </>
        )}
        <dt>{t('ri.extraBalls')}</dt>
        <dd>
          <b>{extra.label[lang]}</b>
          <span className="round-info-desc">{extra.description[lang]}</span>
        </dd>
        {settingRows.map(([key, rule]) => (
          <SettingRow
            key={key}
            label={rule.label[lang]}
            overridden={Object.hasOwn(round.roundSettings, key)}
            value={formatSettingValue(rule, effective[key], lang)}
            roundSettingLabel={t('ri.roundSetting')}
          />
        ))}
        <dt>{t('ri.jokers')}</dt>
        <dd>
          {round.jokerEligible ? t('ri.jokersAllowed') : t('ri.jokersNotAllowed')}
          <span className="round-info-desc">
            {playerId !== undefined && playerId !== null
              ? jokers.some((j) => j.playerId === playerId)
                ? `🃏 ${t('ri.youHaveJoker')}`
                : t('ri.noJoker')
              : t('ri.jokerCount', { n: jokers.length })}
          </span>
        </dd>
      </dl>
      {round.notes.trim() && (
        <div className="round-info-notes">
          <h4>{t('ri.notes')}</h4>
          <p>{round.notes}</p>
        </div>
      )}
      {bullets.length > 0 && (
        <div>
          <h4>{t('ri.howToPlay')}</h4>
          <ul className="round-info-bullets">
            {bullets.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {round.playType === 'duo' && <p className="notice notice-info">{t('ri.duoNote')}</p>}
    </div>
  )
}

function SettingRow({
  label,
  value,
  overridden,
  roundSettingLabel,
}: {
  label: string
  value: string
  overridden: boolean
  roundSettingLabel: string
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {value} {overridden && <Pill tone="accent">{roundSettingLabel}</Pill>}
      </dd>
    </>
  )
}

/** "ℹ️ Info" button that opens the round information card in a modal. */
export function RoundInfoButton({
  round,
  playerId,
  label,
}: {
  round: RoundInfo
  playerId?: number | null
  label?: string
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        aria-label={t('ri.openInfo')}
        className={label ? 'button button-secondary button-small' : 'icon-button'}
        onClick={(event) => {
          event.stopPropagation()
          setOpen(true)
        }}
        onKeyDown={(event) => event.stopPropagation()}
        title={t('ri.openInfo')}
        type="button"
      >
        ℹ️{label ? ` ${label}` : ''}
      </button>
      {open && (
        // React events bubble through portals: keep modal clicks away from clickable parents.
        <span
          className="contents"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Modal onClose={() => setOpen(false)} title={t('ri.openInfo')}>
            <RoundInfoCard playerId={playerId} round={round} />
          </Modal>
        </span>
      )}
    </>
  )
}
