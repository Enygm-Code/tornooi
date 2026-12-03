import { useEffect, useState } from 'react'
import { useData, useLang, useMe, useT } from '../../app/context'
import { AchievementIcon } from '../../components/AchievementIcon'
import { Modal, ProgressBar } from '../../components/ui'
import { api } from '../../lib/api'
import { ACHIEVEMENT_DEFINITIONS, type AchievementRarity } from '../../shared/achievements'
import { formatClock } from '../../shared/format'
import type { AchievementInfo } from '../../shared/model'
import { ChooseNameCard, isPublished, NotPublished, PageTitle } from './playerShared'

type Definition = (typeof ACHIEVEMENT_DEFINITIONS)[number]

const RARITIES: readonly AchievementRarity[] = ['Common', 'Uncommon', 'Rare', 'Very rare']
const RARITY_KEY: Record<AchievementRarity, string> = {
  Common: 'achievements.rarity.common',
  Uncommon: 'achievements.rarity.uncommon',
  Rare: 'achievements.rarity.rare',
  'Very rare': 'achievements.rarity.veryRare',
}

export default function AchievementsPage() {
  const t = useT()
  const lang = useLang()
  const { s, loaded } = useData()
  const { playerId, player } = useMe()
  const [open, setOpen] = useState<Definition | null>(null)
  const published = isPublished(s)
  const tournamentId = s.tournament?.id ?? null

  // "viewed" (Curious): once per device and player.
  useEffect(() => {
    if (!published || tournamentId === null || playerId === null) return
    const flag = `tz-sent-viewed-${tournamentId}-${playerId}`
    try {
      if (localStorage.getItem(flag) === '1') return
    } catch {
      // Without storage we simply send it (the server ignores duplicates).
    }
    api
      .recordPlayerAction(playerId, 'viewed')
      .then(() => {
        try {
          localStorage.setItem(flag, '1')
        } catch {
          // ignore
        }
      })
      .catch(() => {
        // Retried on the next visit.
      })
  }, [published, tournamentId, playerId])

  if (!loaded) return <p className="muted">{t('common.loading')}</p>
  if (!published) return <NotPublished />
  if (playerId === null || !player) {
    return (
      <div className="stack">
        <PageTitle>{t('achievements.title')}</PageTitle>
        <ChooseNameCard />
      </div>
    )
  }

  const mine = new Map<string, AchievementInfo>()
  for (const a of s.achievements) if (a.playerId === playerId) mine.set(a.key, a)
  const holders = new Map<string, Set<number>>()
  for (const a of s.achievements) {
    const set = holders.get(a.key) ?? new Set<number>()
    set.add(a.playerId)
    holders.set(a.key, set)
  }
  const total = ACHIEVEMENT_DEFINITIONS.length
  const got = ACHIEVEMENT_DEFINITIONS.filter((d) => mine.has(d.key)).length

  const openUnlock = open ? mine.get(open.key) : undefined
  const openRound = openUnlock?.roundId ? s.rounds.find((r) => r.id === openUnlock.roundId) : undefined
  const openHolders = open ? (holders.get(open.key)?.size ?? 0) : 0

  return (
    <div className="stack">
      <PageTitle>{t('achievements.title')}</PageTitle>
      <div className="card stack-sm">
        <span>
          <b>{player.name}</b> · {t('achievements.unlockedOf', { n: got, total })}
        </span>
        <ProgressBar max={total} value={got} />
      </div>

      {RARITIES.map((rarity) => {
        const defs = ACHIEVEMENT_DEFINITIONS.filter((d) => d.rarity === rarity)
        const gotHere = defs.filter((d) => mine.has(d.key)).length
        return (
          <section className="stack-sm" key={rarity}>
            <h2 className="row-between ach-section-title">
              <span>{t(RARITY_KEY[rarity])}</span>
              <span className="muted small">
                {gotHere}/{defs.length}
              </span>
            </h2>
            <div className="ach-grid">
              {defs.map((def) => {
                const unlocked = mine.has(def.key)
                return (
                  <button
                    className={`ach-tile${unlocked ? ' unlocked' : ' locked'}`}
                    key={def.key}
                    onClick={() => setOpen(def)}
                    type="button"
                  >
                    <AchievementIcon achievementKey={def.key} locked={!unlocked} size={64} />
                    <span className="ach-tile-name">{def.name}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}

      {open && (
        <Modal onClose={() => setOpen(null)} title={open.name}>
          <div className="stack-sm ach-detail">
            <div className="ach-detail-icon">
              <AchievementIcon achievementKey={open.key} locked={!openUnlock} size={112} />
            </div>
            <p className="muted">{t(RARITY_KEY[open.rarity])}</p>
            <div>
              <h3 className="small">{t('achievements.howTo')}</h3>
              <p>{lang === 'nl' ? open.ruleNl : open.rule}</p>
            </div>
            <p className={openUnlock ? 'text-good' : 'muted'}>
              {openUnlock
                ? openRound
                  ? t('achievements.unlockedAtRound', { time: formatClock(openUnlock.earnedAt), n: openRound.roundNumber })
                  : t('achievements.unlockedAt', { time: formatClock(openUnlock.earnedAt) })
                : t('achievements.notYet')}
            </p>
            <p className="small muted">
              {openHolders === 1 ? t('achievements.holdersOne') : t('achievements.holders', { n: openHolders })}
            </p>
          </div>
        </Modal>
      )}
    </div>
  )
}
