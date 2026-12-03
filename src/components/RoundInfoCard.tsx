// Placeholder — implemented in a later step.
import type { RoundInfo } from '../shared/model'

/** The round information card (9, on admin and player screens). */
export function RoundInfoCard({ round }: { round: RoundInfo; playerId?: number | null }) {
  return <div className="card">Round {round.roundNumber}</div>
}

/** "ℹ️ Info" button that opens the round information card in a modal. */
export function RoundInfoButton({ round }: { round: RoundInfo; playerId?: number | null; label?: string }) {
  return <button className="icon-button" type="button" title={`Round ${round.roundNumber}`}>ℹ️</button>
}
