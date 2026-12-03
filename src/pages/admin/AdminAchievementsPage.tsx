// Admin → Achievements (13.6).
import { useMemo, useState } from 'react'
import { useData } from '../../app/context'
import { AchievementIcon } from '../../components/AchievementIcon'
import { Card, EmptyState, Modal, Pill } from '../../components/ui'
import { ACHIEVEMENT_DEFINITIONS } from '../../shared/achievements'
import { formatClock } from '../../shared/format'
import type { AchievementInfo, StateSnapshot } from '../../shared/model'
import '../../styles/reports.css'

const RARITIES = ['Common', 'Uncommon', 'Rare', 'Very rare'] as const
type Definition = (typeof ACHIEVEMENT_DEFINITIONS)[number]

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "Round N · day hh:mm" (local time). */
function unlockedLabel(s: StateSnapshot, unlock: AchievementInfo): string {
  const round = unlock.roundId === null ? undefined : s.rounds.find((r) => r.id === unlock.roundId)
  const d = new Date(unlock.earnedAt)
  const when = Number.isNaN(d.getTime()) ? '' : `${DAY[d.getDay()]} ${formatClock(unlock.earnedAt)}`
  return round ? `Round ${round.roundNumber} · ${when}` : when
}

function rarityTone(rarity: string): 'muted' | 'good' | 'accent' | 'warn' {
  return rarity === 'Common' ? 'muted' : rarity === 'Uncommon' ? 'good' : rarity === 'Rare' ? 'accent' : 'warn'
}

export default function AdminAchievementsPage() {
  const { s } = useData()
  const [playerId, setPlayerId] = useState<number | 'all'>('all')
  const [open, setOpen] = useState<Definition | null>(null)
  const playerName = useMemo(() => new Map(s.players.map((p) => [p.id, p.name])), [s.players])
  const unlocks = useMemo(
    () => s.achievements.filter((a) => playerName.has(a.playerId) && ACHIEVEMENT_DEFINITIONS.some((d) => d.key === a.key)),
    [s.achievements, playerName],
  )
  const countByPlayer = new Map<number, number>()
  for (const u of unlocks) countByPlayer.set(u.playerId, (countByPlayer.get(u.playerId) ?? 0) + 1)
  const players = [...s.players].sort((a, b) => a.name.localeCompare(b.name))
  const selected = playerId === 'all' ? null : players.find((p) => p.id === playerId) ?? null

  return (
    <div className="stack">
      <h1>Achievements</h1>
      <div className="row-between">
        <select
          aria-label="Player"
          onChange={(e) => setPlayerId(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          value={selected ? selected.id : 'all'}
        >
          <option value="all">All players</option>
          {players.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({countByPlayer.get(p.id) ?? 0})
            </option>
          ))}
        </select>
        <p className="muted">
          {unlocks.length} unlocks · {countByPlayer.size} of {s.players.length} players have at least one ·{' '}
          {ACHIEVEMENT_DEFINITIONS.length} achievements
        </p>
      </div>

      {selected ? (
        <PlayerView name={selected.name} s={s} unlocks={unlocks.filter((u) => u.playerId === selected.id)} />
      ) : (
        RARITIES.map((rarity) => (
          <Card key={rarity} title={rarity}>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Icon</th>
                    <th>Achievement</th>
                    <th>How to unlock</th>
                    <th className="num">Players</th>
                  </tr>
                </thead>
                <tbody>
                  {ACHIEVEMENT_DEFINITIONS.filter((d) => d.rarity === rarity).map((d) => (
                    <tr
                      className="clickable"
                      key={d.key}
                      onClick={() => setOpen(d)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setOpen(d)
                        }
                      }}
                      tabIndex={0}
                    >
                      <td>
                        <AchievementIcon achievementKey={d.key} size={36} />
                      </td>
                      <td>
                        <b>{d.name}</b>
                      </td>
                      <td className="small">{d.rule}</td>
                      <td className="num">{unlocks.filter((u) => u.key === d.key).length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ))
      )}

      {open && (
        <Modal onClose={() => setOpen(null)} title={open.name}>
          <div className="row">
            <AchievementIcon achievementKey={open.key} size={72} />
            <div className="stack-sm">
              <Pill tone={rarityTone(open.rarity)}>{open.rarity}</Pill>
              <p>
                <b>How to unlock:</b> {open.rule}
              </p>
            </div>
          </div>
          {(() => {
            const holders = unlocks
              .filter((u) => u.key === open.key)
              .sort((a, b) => (a.earnedAt < b.earnedAt ? -1 : 1))
            if (holders.length === 0) return <p className="muted">Nobody has this yet.</p>
            return (
              <table className="data">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Unlocked</th>
                  </tr>
                </thead>
                <tbody>
                  {holders.map((u) => (
                    <tr key={u.playerId}>
                      <td>
                        <button
                          className="link-button"
                          onClick={() => {
                            setPlayerId(u.playerId)
                            setOpen(null)
                          }}
                          type="button"
                        >
                          {playerName.get(u.playerId)}
                        </button>
                      </td>
                      <td>{unlockedLabel(s, u)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          })()}
        </Modal>
      )}
    </div>
  )
}

function PlayerView({ s, name, unlocks: mine }: { s: StateSnapshot; name: string; unlocks: AchievementInfo[] }) {
  const byKey = new Map(mine.map((u) => [u.key, u]))
  const unlocked = ACHIEVEMENT_DEFINITIONS.filter((d) => byKey.has(d.key))
  const locked = ACHIEVEMENT_DEFINITIONS.filter((d) => !byKey.has(d.key))
  return (
    <>
      <Card title={`${name} · ${unlocked.length} of ${ACHIEVEMENT_DEFINITIONS.length} unlocked`}>
        {unlocked.length === 0 ? (
          <EmptyState icon="🏅" title="No achievements unlocked yet" />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Icon</th>
                  <th>Achievement</th>
                  <th>Rarity</th>
                  <th>Unlocked</th>
                </tr>
              </thead>
              <tbody>
                {unlocked.map((d) => (
                  <tr key={d.key}>
                    <td>
                      <AchievementIcon achievementKey={d.key} size={36} />
                    </td>
                    <td>
                      <b>{d.name}</b>
                      <div className="muted small">{d.rule}</div>
                    </td>
                    <td>
                      <Pill tone={rarityTone(d.rarity)}>{d.rarity}</Pill>
                    </td>
                    <td>{unlockedLabel(s, byKey.get(d.key) as AchievementInfo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title={`Not unlocked yet (${locked.length})`}>
        <div className="locked-grid">
          {locked.map((d) => (
            <div className="locked-tile" key={d.key} title={d.rule}>
              <AchievementIcon achievementKey={d.key} locked size={44} />
              <span>{d.name}</span>
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}
