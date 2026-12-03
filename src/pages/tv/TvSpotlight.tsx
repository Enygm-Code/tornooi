// Spotlight slide (20): Player/Team of the round, Climber of the round and the
// latest Rare / Very rare achievement unlocks.
import { AchievementIcon } from '../../components/AchievementIcon'
import { Glyph } from '../../components/ui'
import {
  achievementRarity,
  lookups,
  playerRoundTitle,
  recentRareUnlocks,
  type Spotlight,
} from '../../shared/compute'
import { ACHIEVEMENT_DEFINITIONS } from '../../shared/achievements'
import { formatPoints, formatResult } from '../../shared/format'
import type { StateSnapshot, StandingsLike } from './tvTypes'

const NAME_BY_KEY = new Map<string, string>(ACHIEVEMENT_DEFINITIONS.map((a) => [a.key, a.name]))

export function TvSpotlight({ s, spotlight, standings }: { s: StateSnapshot; spotlight: Spotlight; standings: StandingsLike }) {
  const l = lookups(s)
  const { round, ranking, top, climbers } = spotlight
  const allroundRank = (playerId: number) =>
    standings.allround.find((row) => row.kind === 'player' && row.id === playerId)?.rank ?? null
  const isDuo = round.playType === 'duo'
  const shownTop = top.slice(0, 4)
  const rare = recentRareUnlocks(s.achievements, 6)
  const subtitle = `Round ${round.roundNumber} · ${playerRoundTitle(round)} · ${round.tableName}`

  return (
    <div className="tv-spotlight" key={round.id}>
      <section className="tv-spot-section">
        <h2>⭐ {isDuo ? 'Team of the round' : 'Player of the round'}</h2>
        <div className="tv-spot-cards">
          {shownTop.map((entry) => {
            const team = entry.teamId !== null ? l.teamById.get(entry.teamId) : undefined
            const player = entry.kind === 'player' ? l.playerById.get(entry.id) : undefined
            return (
              <article className="tv-spot-card tv-sparkle" key={`${entry.kind}${entry.id}`}>
                <div className="tv-spot-icon" style={isDuo && team ? { background: team.colorHex } : undefined}>
                  <Glyph iconKey={isDuo ? team?.iconKey : player?.iconKey ?? team?.iconKey} />
                </div>
                <div className="tv-spot-body">
                  <h3>{isDuo ? team?.name : player?.name}</h3>
                  <p className="tv-spot-sub">{subtitle}</p>
                  {isDuo && (
                    <ul className="tv-spot-members">
                      {entry.playerIds.map((id) => (
                        <li key={id}>
                          {l.playerById.get(id)?.name}{' '}
                          <span className="tv-dim">Allround #{allroundRank(id) ?? '—'}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="tv-spot-stats">
                    <span>
                      <small>Result</small>
                      {formatResult(round.measurement, entry.value, entry.isFailure, ranking.millions)}
                    </span>
                    <span>
                      <small>Points</small>
                      <b className={entry.joker ? 'tv-joker-points' : undefined}>{formatPoints(entry.points ?? 0)}</b>
                    </span>
                    {!isDuo && (
                      <span>
                        <small>Allround</small>#{allroundRank(entry.id) ?? '—'}
                      </span>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
          {top.length > 4 && <div className="tv-spot-more">+ {top.length - 4} more</div>}
        </div>
      </section>

      <section className="tv-spot-section">
        <h2>📈 Climber of the round</h2>
        {climbers.length === 0 ? (
          <p className="tv-dim">Nobody climbed in the Allround standings this round.</p>
        ) : (
          <div className="tv-spot-cards">
            {climbers.slice(0, 4).map((climber) => {
              const player = l.playerById.get(climber.playerId)
              const team = l.teamByPlayer.get(climber.playerId)
              return (
                <article className="tv-spot-card tv-sparkle" key={climber.playerId}>
                  <div className="tv-spot-icon">
                    <Glyph iconKey={player?.iconKey ?? team?.iconKey} />
                  </div>
                  <div className="tv-spot-body">
                    <h3>{player?.name}</h3>
                    <p className="tv-climb">
                      #{climber.before} → #{climber.now}
                    </p>
                    <p className="tv-climb-gain">▲ {climber.gain} places</p>
                  </div>
                </article>
              )
            })}
            {climbers.length > 4 && <div className="tv-spot-more">+ {climbers.length - 4} more</div>}
          </div>
        )}
      </section>

      {rare.length > 0 && (
        <section className="tv-rare-strip">
          {rare.map((a) => (
            <div className="tv-rare" key={`${a.playerId}-${a.key}`}>
              <AchievementIcon achievementKey={a.key} size={44} />
              <span>
                <b>{l.playerById.get(a.playerId)?.name}</b>
                <small>
                  {NAME_BY_KEY.get(a.key)} · {achievementRarity(a.key)}
                </small>
              </span>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
