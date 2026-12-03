// Podium on the TV: mirrors settings_json.ceremony, never reveals anything itself.
import { Glyph } from '../../components/ui'
import type { PodiumPage, PodiumPlace } from '../../shared/compute'
import { formatPoints, medal } from '../../shared/format'
import type { CeremonyState } from '../../shared/model'

const CONFETTI_COLORS = ['#ffcf3d', '#38e8ff', '#ff5fa2', '#4dff8a', '#c77dff', '#ff8a3d']

function Confetti() {
  return (
    <div aria-hidden="true" className="tv-confetti">
      {Array.from({ length: 48 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
            animationDelay: `${(i % 12) * 0.25}s`,
            animationDuration: `${3 + (i % 5) * 0.6}s`,
          }}
        />
      ))}
    </div>
  )
}

function Step({ place, revealed, view }: { place: PodiumPlace; revealed: boolean; view: PodiumPage['view'] }) {
  return (
    <div className={`tv-step tv-step-${place.place}${revealed ? ' revealed' : ''}`}>
      <div className="tv-step-top">
        {!revealed ? (
          <span className="tv-step-unknown">?</span>
        ) : place.entries.length === 0 ? (
          <span className="tv-dim">—</span>
        ) : (
          <div className="tv-step-entries">
            {place.place === 1 && <span className="tv-crown">👑</span>}
            {place.entries.map((entry) => (
              <div className="tv-step-entry" key={entry.key}>
                <span className="tv-step-badge">
                  <Glyph iconKey={entry.iconKey} />
                </span>
                <b>{entry.name}</b>
                {entry.members.length > 0 && <small>{entry.members.join(' & ')}</small>}
                <span className="tv-step-value">
                  {view === 'achievements' ? `🏅 ${entry.value}` : `${formatPoints(entry.value)} pts`}
                </span>
              </div>
            ))}
            {place.place === 1 && <span className="tv-champion">Champion!</span>}
          </div>
        )}
      </div>
      <div className="tv-step-block">
        <span>{medal(place.place)}</span>
        <b>{place.place}</b>
      </div>
    </div>
  )
}

export function TvPodium({ page, ceremony }: { page: PodiumPage; ceremony: CeremonyState }) {
  const empty = page.places.every((p) => p.entries.length === 0)
  if (empty) {
    return (
      <div className="tv-podium">
        <p className="tv-podium-empty">No ranking yet</p>
      </div>
    )
  }
  const isRevealed = (place: 1 | 2 | 3) => ceremony.revealed >= 4 - place
  const byPlace = (p: 1 | 2 | 3) => page.places.find((x) => x.place === p) ?? { place: p, entries: [] }
  const firstShown = isRevealed(1) && byPlace(1).entries.length > 0
  return (
    <div className="tv-podium">
      {firstShown && <Confetti key={page.view} />}
      <div className="tv-steps">
        {([2, 1, 3] as const).map((p) => (
          <Step key={p} place={byPlace(p)} revealed={isRevealed(p)} view={page.view} />
        ))}
      </div>
    </div>
  )
}
