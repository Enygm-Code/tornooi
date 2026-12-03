// Flying objects per theme (21.1): a light, semi-transparent full-screen layer on
// player pages only. Hidden with prefers-reduced-motion (see player.css).
import { useState } from 'react'
import type { ThemeKey } from '../shared/model'
import '../styles/player.css'

type Motion = 'roll' | 'fall'
const THEME_OBJECTS: Partial<Record<ThemeKey, { motion: Motion; glyphs: string[] }>> = {
  the_zone: { motion: 'roll', glyphs: ['🎱', '⚡', '✨', '💫', '🔷', '🟣'] },
  retro_arcade: { motion: 'roll', glyphs: ['👾', '🕹️', '🎮', '⭐', '🍒', '🏁'] },
  spring: { motion: 'roll', glyphs: ['🌸', '🌷', '🌼', '🌺', '🌻'] },
  summer: { motion: 'roll', glyphs: ['☀️', '🌞', '🌅', '😎'] },
  autumn: { motion: 'fall', glyphs: ['🍂', '🍁', '🍃', '🌰'] },
  winter: { motion: 'fall', glyphs: ['❄️', '❅', '❆', '⛄', '🧣', '🧤', '⛸️'] },
  valentine: { motion: 'fall', glyphs: ['🌹', '💗', '💕', '💖', '❤️'] },
  easter: { motion: 'roll', glyphs: ['🥚', '🐰', '🐣', '🐇', '🥚'] },
  halloween: { motion: 'roll', glyphs: ['👻', '🎃', '🧟', '🦇'] },
  christmas: { motion: 'fall', glyphs: ['🎄', '🎅', '🎁', '⛄'] },
}

interface FlyingObject {
  glyph: string
  duration: number
  delay: number
  offset: number
  size: number
  big: boolean
}

function makeObjects(theme: ThemeKey): FlyingObject[] {
  const config = THEME_OBJECTS[theme]
  if (!config) return []
  const count = Math.min(config.glyphs.length, 3 + Math.floor(Math.random() * 3))
  const start = Math.floor(Math.random() * config.glyphs.length)
  return Array.from({ length: count }, (_, index) => {
    const glyph = config.glyphs[(start + index) % config.glyphs.length]
    const duration = 14 + Math.random() * 30
    return {
      glyph,
      duration,
      delay: -Math.random() * duration,
      offset: 5 + ((index + Math.random()) / count) * 85,
      size: 26 + Math.random() * 18,
      big: theme === 'easter' && (glyph === '🐰' || glyph === '🐇'),
    }
  })
}

function Layer({ theme }: { theme: ThemeKey }) {
  // Random once per page load (and per theme switch).
  const [objects] = useState(() => makeObjects(theme))
  const motion = THEME_OBJECTS[theme]?.motion ?? 'roll'
  if (objects.length === 0) return null
  return (
    <div aria-hidden="true" className={`flying-layer flying-${motion}`}>
      {objects.map((object, index) => (
        <span
          className="flying-object"
          key={index}
          style={{
            animationDuration: `${object.duration}s`,
            animationDelay: `${object.delay}s`,
            fontSize: `${object.big ? object.size * 1.8 : object.size}px`,
            ...(motion === 'fall' ? { left: `${object.offset}vw` } : { top: `${object.offset}vh` }),
          }}
        >
          {object.glyph}
        </span>
      ))}
    </div>
  )
}

export function ThemeDecorations({ theme }: { theme: ThemeKey }) {
  return <Layer key={theme} theme={theme} />
}
