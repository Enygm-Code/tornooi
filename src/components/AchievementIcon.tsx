// Placeholder — implemented in a later step.
/** Custom neon arcade-style icon for an achievement key. */
export function AchievementIcon({ achievementKey, size = 48 }: { achievementKey: string; size?: number; locked?: boolean }) {
  return <span style={{ fontSize: size * 0.6 }} title={achievementKey}>🏅</span>
}
