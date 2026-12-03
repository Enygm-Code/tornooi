// Custom neon arcade-style icons, one per achievement key. Inline SVG with a glow
// filter, tinted by rarity; `locked` renders greyscale and dimmed.
import { useId, type ReactNode } from 'react'
import { achievementRarity } from '../shared/compute'

const RARITY_COLOR: Record<string, string> = {
  Common: '#38e8ff',
  Uncommon: '#4dff8a',
  Rare: '#c77dff',
  'Very rare': '#ffcf3d',
}

/** Inner drawings on a 48×48 grid; stroke = rarity colour, fill="currentColor" for solids. */
const DRAWINGS: Record<string, ReactNode> = {
  champion: (
    <>
      <path d="M16 13h16v7a8 8 0 0 1-16 0z" />
      <path d="M16 15h-4a4 4 0 0 0 4 6M32 15h4a4 4 0 0 1-4 6" />
      <path d="M24 28v5M18 36h12" />
      <text x="24" y="22" textAnchor="middle" fontSize="7" fill="currentColor" stroke="none">1</text>
    </>
  ),
  wooden_spoon: (
    <>
      <ellipse cx="29" cy="17" rx="6" ry="8" transform="rotate(35 29 17)" />
      <path d="M25 23 13 36" strokeWidth="3" />
    </>
  ),
  dream_team: (
    <>
      <circle cx="18" cy="17" r="4" />
      <circle cx="30" cy="17" r="4" />
      <path d="M11 32c0-5 3-8 7-8s7 3 7 8M23 32c0-5 3-8 7-8s7 3 7 8" />
      <path d="M24 9l1.5 3 3 .4-2.2 2 .6 3-2.9-1.5-2.9 1.5.6-3-2.2-2 3-.4z" fill="currentColor" />
    </>
  ),
  beat_the_clock: (
    <>
      <circle cx="24" cy="26" r="10" />
      <path d="M24 26v-6M24 26l5 3M21 13h6M24 13v3" />
      <path d="M8 22h6M6 27h7M8 32h6" />
    </>
  ),
  millionaire: (
    <>
      <rect x="10" y="14" width="28" height="18" rx="3" />
      <text x="24" y="27" textAnchor="middle" fontSize="10" fontWeight="700" fill="currentColor" stroke="none">1M</text>
      <path d="M13 36h22" />
    </>
  ),
  iron_player: (
    <>
      <path d="M24 9l12 5v9c0 8-5 13-12 16-7-3-12-8-12-16v-9z" />
      <path d="M18 23l4 4 8-8" />
    </>
  ),
  chatterbox: (
    <>
      <path d="M10 13h22a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H19l-6 5v-5h-3a3 3 0 0 1-3-3V16a3 3 0 0 1 3-3z" />
      <circle cx="15" cy="22" r="1.4" fill="currentColor" />
      <circle cx="21" cy="22" r="1.4" fill="currentColor" />
      <circle cx="27" cy="22" r="1.4" fill="currentColor" />
      <path d="M38 18h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-1v4l-4-4" />
    </>
  ),
  famous: (
    <>
      <path d="M24 8l4.5 9.5 10 1.2-7.4 7 2 10L24 31l-9.1 4.7 2-10-7.4-7 10-1.2z" />
      <path d="M8 10l3 3M40 10l-3 3M24 40v-3" />
    </>
  ),
  whos_that: (
    <>
      <circle cx="24" cy="18" r="6" />
      <path d="M13 37c0-7 5-11 11-11s11 4 11 11" />
      <text x="36" y="15" fontSize="10" fontWeight="700" fill="currentColor" stroke="none">?</text>
    </>
  ),
  plugged_in: (
    <>
      <path d="M17 10v8M31 10v8" />
      <path d="M13 18h22v5a11 11 0 0 1-22 0z" />
      <path d="M24 34v6" />
      <path d="M23 22l-2 5h4l-2 5" />
    </>
  ),
  iconic_player: (
    <>
      <rect x="11" y="11" width="26" height="26" rx="7" />
      <circle cx="20" cy="21" r="1.6" fill="currentColor" />
      <circle cx="28" cy="21" r="1.6" fill="currentColor" />
      <path d="M18 28c3 3 9 3 12 0" />
    </>
  ),
  makeover: (
    <>
      <path d="M24 10a14 14 0 1 0 0 28c2 0 3-1.5 2-3.5s0-3.5 2-3.5h4a6 6 0 0 0 6-6c0-8-6-15-14-15z" />
      <circle cx="17" cy="20" r="2" fill="currentColor" />
      <circle cx="24" cy="16" r="2" fill="currentColor" />
      <circle cx="31" cy="20" r="2" fill="currentColor" />
      <circle cx="17" cy="28" r="2" fill="currentColor" />
    </>
  ),
  partners_in_crime: (
    <>
      <rect x="9" y="13" width="15" height="21" rx="2" transform="rotate(-12 16 23)" />
      <rect x="24" y="13" width="15" height="21" rx="2" transform="rotate(12 31 23)" />
      <text x="16" y="27" textAnchor="middle" fontSize="9" fill="currentColor" stroke="none">J</text>
      <text x="32" y="27" textAnchor="middle" fontSize="9" fill="currentColor" stroke="none">J</text>
    </>
  ),
  curious: (
    <>
      <circle cx="21" cy="21" r="9" />
      <path d="M28 28l9 9" strokeWidth="3" />
      <path d="M17 19a4 4 0 0 1 4-3" />
    </>
  ),
  podium_regular: (
    <>
      <path d="M8 36V26h10v10M18 36V18h12v18M30 36V28h10v8M6 36h36" />
      <text x="24" y="28" textAnchor="middle" fontSize="7" fill="currentColor" stroke="none">5×</text>
    </>
  ),
  rock_bottom_twice: (
    <>
      <path d="M10 36l6-9 5 4 6-10 5 6 6-4v13z" />
      <path d="M16 12v8M13 17l3 3 3-3M30 10v8M27 15l3 3 3-3" />
    </>
  ),
  middle_of_the_road: (
    <>
      <path d="M16 38l4-28M32 38l-4-28" />
      <path d="M24 12v4M24 21v5M24 31v6" strokeWidth="2.5" />
    </>
  ),
  so_close: (
    <>
      <circle cx="24" cy="24" r="13" />
      <circle cx="24" cy="24" r="7" />
      <circle cx="24" cy="24" r="1.6" fill="currentColor" />
      <path d="M33 13l5-5M34 18l-4 0 2-4" />
      <circle cx="27" cy="21" r="1.3" fill="currentColor" />
    </>
  ),
  steady_eddie: (
    <>
      <path d="M8 30c4 0 4-6 8-6s4 6 8 6 4-6 8-6 4 6 8 6" />
      <path d="M8 18h32" strokeDasharray="3 3" />
    </>
  ),
  comeback_kid: (
    <>
      <path d="M10 34l9-9 6 5 12-14" />
      <path d="M30 16h7v7" />
    </>
  ),
  free_fall: (
    <>
      <path d="M10 14l9 9 6-5 12 14" />
      <path d="M30 32h7v-7" />
    </>
  ),
  king_of_the_hill: (
    <>
      <path d="M8 38l16-20 16 20z" />
      <path d="M17 15l2.5-6 4.5 4 4.5-4 2.5 6z" />
    </>
  ),
  joker_paid_off: (
    <>
      <rect x="14" y="10" width="20" height="28" rx="3" />
      <text x="24" y="28" textAnchor="middle" fontSize="11" fontWeight="700" fill="currentColor" stroke="none">J</text>
      <path d="M36 14l3-3M38 20h4" />
      <circle cx="38" cy="32" r="4" />
      <text x="38" y="34.5" textAnchor="middle" fontSize="6" fill="currentColor" stroke="none">3</text>
    </>
  ),
  no_show: (
    <>
      <circle cx="24" cy="24" r="12" />
      <path d="M15.5 15.5l17 17" />
      <text x="24" y="42" textAnchor="middle" fontSize="6" fill="currentColor" stroke="none">N/A</text>
    </>
  ),
  all_for_the_team: (
    <>
      <circle cx="17" cy="16" r="4" />
      <circle cx="31" cy="16" r="4" />
      <path d="M11 30c0-5 3-8 6-8M37 30c0-5-3-8-6-8" />
      <path d="M24 36l-6-6a3.5 3.5 0 0 1 6-3 3.5 3.5 0 0 1 6 3z" fill="currentColor" />
    </>
  ),
  hat_trick: (
    <>
      <path d="M12 30h24M16 30l2-14h12l2 14" />
      <path d="M14 34h20" />
      <circle cx="15" cy="10" r="2" fill="currentColor" />
      <circle cx="24" cy="8" r="2" fill="currentColor" />
      <circle cx="33" cy="10" r="2" fill="currentColor" />
    </>
  ),
  photo_finish: (
    <>
      <path d="M24 8v32" strokeDasharray="2 2" />
      <circle cx="18" cy="24" r="5" />
      <circle cx="30" cy="24" r="5" />
      <path d="M8 30l4 0M36 30h4" />
    </>
  ),
  rollercoaster: (
    <>
      <path d="M6 32c5-16 9-16 12 0s7 16 12-4 8-12 12-4" />
      <path d="M10 38v-4M22 38v-6M34 38v-8" />
    </>
  ),
  perfect_joker: (
    <>
      <rect x="13" y="9" width="22" height="30" rx="3" />
      <path d="M18 18l3-4 3 4 3-4 3 4-1.5 4h-9z" />
      <text x="24" y="33" textAnchor="middle" fontSize="8" fill="currentColor" stroke="none">1</text>
    </>
  ),
  joker_backfire: (
    <>
      <rect x="13" y="10" width="22" height="28" rx="3" />
      <path d="M17 20l14 10M31 20 17 30" />
      <path d="M36 9l2-3M40 12l3-1M10 9l-2-3" />
    </>
  ),
  above_average: (
    <>
      <path d="M8 28h32" strokeDasharray="3 3" />
      <path d="M12 22l7-5 7 3 9-8" />
      <path d="M30 12h5v5" />
      <path d="M12 36h24" />
    </>
  ),
  early_bird: (
    <>
      <path d="M12 26c0-7 5-12 12-12 5 0 9 3 10 7l5 1-5 3c-1 6-6 9-12 9-6 0-10-3-10-8z" />
      <circle cx="30" cy="20" r="1.4" fill="currentColor" />
      <path d="M17 26c3 2 7 2 10 0" />
      <path d="M38 8a5 5 0 0 1 0 8" />
    </>
  ),
  double_joker: (
    <>
      <rect x="8" y="12" width="18" height="25" rx="3" transform="rotate(-10 17 24)" />
      <rect x="22" y="11" width="18" height="25" rx="3" transform="rotate(10 31 24)" />
      <path d="M27 18l2-3 2 3 2-3 2 3-1 3h-6z" />
      <path d="M11 20l2-3 2 3 2-3 2 3-1 3h-6z" />
    </>
  ),
  collector: (
    <>
      <circle cx="16" cy="18" r="5" />
      <circle cx="32" cy="18" r="5" />
      <circle cx="24" cy="31" r="5" />
      <path d="M16 23v6l-3 2M32 23v6l3 2" />
      <text x="24" y="44" textAnchor="middle" fontSize="6" fill="currentColor" stroke="none">20+</text>
    </>
  ),
}

/** Custom neon arcade-style icon for an achievement key. */
export function AchievementIcon({
  achievementKey,
  size = 48,
  locked = false,
}: {
  achievementKey: string
  size?: number
  locked?: boolean
}) {
  const id = useId().replace(/:/g, '')
  const rarity = achievementRarity(achievementKey) ?? 'Common'
  const color = locked ? '#8a8a96' : RARITY_COLOR[rarity] ?? RARITY_COLOR.Common
  const drawing = DRAWINGS[achievementKey] ?? <circle cx="24" cy="24" r="8" />
  return (
    <svg
      aria-hidden="true"
      className={`achievement-icon${locked ? ' achievement-icon-locked' : ''}`}
      height={size}
      style={{ color, opacity: locked ? 0.45 : 1, filter: locked ? 'grayscale(1)' : undefined, flex: 'none' }}
      viewBox="0 0 48 48"
      width={size}
    >
      <defs>
        <filter height="160%" id={`glow-${id}`} width="160%" x="-30%" y="-30%">
          <feGaussianBlur in="SourceGraphic" result="blur" stdDeviation={locked ? 0 : 1.4} />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <radialGradient cx="50%" cy="40%" id={`bg-${id}`} r="65%">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor="#0b0a14" stopOpacity="0.95" />
        </radialGradient>
      </defs>
      <rect fill={`url(#bg-${id})`} height="46" rx="12" stroke={color} strokeOpacity="0.55" width="46" x="1" y="1" />
      <g
        fill="none"
        filter={`url(#glow-${id})`}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      >
        {drawing}
      </g>
    </svg>
  )
}
