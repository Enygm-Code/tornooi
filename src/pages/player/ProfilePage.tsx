import { useEffect, useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useAction, useData, useLang, useMe, usePlayerTheme, useT, useToast } from '../../app/context'
import { IconPicker, Points, Pill } from '../../components/ui'
import { api } from '../../lib/api'
import {
  allroundRankHistory,
  lookups,
  playerGroupId,
  playerJokerRounds,
  playerRoundTitle,
  playerTeam,
  teammateOf,
  type RoundRanking,
  type StandingRow,
} from '../../shared/compute'
import { formatPoints, formatResult } from '../../shared/format'
import { getIconGlyph } from '../../shared/iconCatalog'
import type { RoundInfo, StateSnapshot } from '../../shared/model'
import { isPublished, NotPublished, PageTitle } from './playerShared'

type TFn = ReturnType<typeof useT>

interface ThemeColors {
  bg: string
  panel: string
  panel2: string
  border: string
  text: string
  muted: string
  accent: string
  accent2: string
  joker: string
}

const FALLBACK_COLORS: ThemeColors = {
  bg: '#101018',
  panel: '#1a1a26',
  panel2: '#242434',
  border: '#ffffff22',
  text: '#f2f2f7',
  muted: '#a0a0b4',
  accent: '#8b7bff',
  accent2: '#ff8a3d',
  joker: '#e879f9',
}

function readColors(): ThemeColors {
  const style = getComputedStyle(document.documentElement)
  const v = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  return {
    bg: v('--bg', FALLBACK_COLORS.bg),
    panel: v('--panel', FALLBACK_COLORS.panel),
    panel2: v('--panel-2', FALLBACK_COLORS.panel2),
    border: v('--border', FALLBACK_COLORS.border),
    text: v('--text', FALLBACK_COLORS.text),
    muted: v('--muted', FALLBACK_COLORS.muted),
    accent: v('--accent', FALLBACK_COLORS.accent),
    accent2: v('--accent-2', FALLBACK_COLORS.accent2),
    joker: v('--joker', FALLBACK_COLORS.joker),
  }
}

/** The current theme's colours as concrete values (for SVG attributes and the canvas). */
function useThemeColors(): ThemeColors {
  const [theme] = usePlayerTheme()
  const [colors, setColors] = useState<ThemeColors>(FALLBACK_COLORS)
  useEffect(() => {
    // The shell applies data-theme in its own effect, which runs after ours: read one frame later.
    const frame = requestAnimationFrame(() => setColors(readColors()))
    return () => cancelAnimationFrame(frame)
  }, [theme])
  return colors
}

interface RoundLine {
  round: RoundInfo
  ranking: RoundRanking | undefined
  played: boolean
  result: string | null
  points: number | null
  rank: number | null
  joker: boolean
}

interface ProfileStats {
  allround: StandingRow | undefined
  allroundCount: number
  bestSingle: StandingRow | undefined
  bestSingleCount: number
  bestTeam: StandingRow | undefined
  bestTeamCount: number
  jokersUsed: number
  jokersMax: number
  bestRound: RoundLine | null
  played: number
  activeRounds: number
  lines: RoundLine[]
  history: { round: number; rank: number }[]
  completeRounds: number
  allroundSize: number
}

function buildStats(s: StateSnapshot, rankings: readonly RoundRanking[], standings: StateSnapshot['standings'], playerId: number): ProfileStats {
  const team = playerTeam(s, playerId)
  const groupId = playerGroupId(s, playerId)
  const l = lookups(s)
  const real = (rows: StandingRow[]) => rows.filter((row) => row.kind !== 'dummy')
  const allroundRows = real(standings.allround)
  const bestSingleRows = real(standings.bestSingle)
  const bestTeamRows = real(standings.bestTeam)
  const rankingById = new Map(rankings.map((r) => [r.roundId, r]))
  const rounds = [...s.rounds].sort((a, b) => a.roundNumber - b.roundNumber)

  const lines: RoundLine[] = rounds.map((round) => {
    const ranking = rankingById.get(round.id)
    const entry = ranking?.entries.find((e) => e.playerIds.includes(playerId))
    const groupStatus =
      groupId === null ? undefined : l.roundGroupsOf(round.id).find((rg) => rg.groupId === groupId)?.status
    const confirmed = groupStatus === 'confirmed' && round.status !== 'cancelled'
    return {
      round,
      ranking,
      played: confirmed && !!entry,
      result: confirmed && entry ? formatResult(round.measurement, entry.value, entry.isFailure, ranking?.millions) : null,
      points: confirmed && entry ? entry.points : null,
      rank: confirmed && entry ? entry.rank : null,
      joker: entry?.joker ?? false,
    }
  })

  let bestRound: RoundLine | null = null
  for (const line of lines) {
    if (line.round.status === 'cancelled' || line.points === null) continue
    if (!bestRound || (line.points > (bestRound.points ?? -1))) bestRound = line
  }

  const history = allroundRankHistory(s, rankings)
    .filter((h) => h.playerId === playerId)
    .map((h) => ({ round: h.roundNumber, rank: h.rank }))

  return {
    allround: allroundRows.find((row) => row.kind === 'player' && row.id === playerId),
    allroundCount: allroundRows.length,
    bestSingle: bestSingleRows.find((row) => row.kind === 'player' && row.id === playerId),
    bestSingleCount: bestSingleRows.length,
    bestTeam: team ? bestTeamRows.find((row) => row.kind === 'team' && row.id === team.id) : undefined,
    bestTeamCount: bestTeamRows.length,
    jokersUsed: playerJokerRounds(s, playerId).length,
    jokersMax: s.tournament?.maxJokersPerPlayer ?? 0,
    bestRound,
    played: lines.filter((line) => line.played).length,
    activeRounds: rounds.filter((r) => r.status !== 'cancelled').length,
    lines,
    history,
    completeRounds: rankings.filter((r) => r.complete).length,
    allroundSize: Math.max(1, allroundRows.length),
  }
}

function StatTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat-tile">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  )
}

function rankText(t: TFn, row: StandingRow | undefined, count: number): { value: string; sub?: string } {
  if (!row || row.rank === null || row.total <= 0) return { value: t('profile.notRanked') }
  return { value: t('profile.rankOf', { r: row.rank, n: count }), sub: `${formatPoints(row.total)} ${t('common.pts')}` }
}

function RankChart({ history, size, colors }: { history: ProfileStats['history']; size: number; colors: ThemeColors }) {
  const t = useT()
  const maxRank = Math.max(size, ...history.map((h) => h.rank))
  return (
    <div className="rank-chart" role="img" aria-label={t('profile.chartTitle')}>
      <ResponsiveContainer height={240} width="100%">
        <LineChart data={history} margin={{ top: 18, right: 18, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={colors.border} strokeDasharray="2 4" vertical={false} />
          <XAxis
            dataKey="round"
            stroke={colors.muted}
            tick={{ fill: colors.muted, fontSize: 12 }}
            tickFormatter={(value: number) => `R${value}`}
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            domain={[1, maxRank]}
            reversed
            stroke={colors.muted}
            tick={{ fill: colors.muted, fontSize: 12 }}
            tickFormatter={(value: number) => `#${value}`}
            tickLine={false}
            width={40}
          />
          <Tooltip
            contentStyle={{ background: colors.panel, border: `1px solid ${colors.border}`, borderRadius: 9, color: colors.text }}
            cursor={{ stroke: colors.muted, strokeDasharray: '3 3' }}
            formatter={(value) => [`#${String(value)}`, t('profile.chartRank')]}
            labelFormatter={(label) => t('common.roundN', { n: String(label) })}
          />
          <Line
            activeDot={{ r: 7, fill: colors.accent, stroke: colors.panel, strokeWidth: 2 }}
            dataKey="rank"
            dot={{ r: 5, fill: colors.accent, stroke: colors.panel, strokeWidth: 2 }}
            isAnimationActive={false}
            label={{ position: 'top', fill: colors.text, fontSize: 11, offset: 9 }}
            stroke={colors.accent}
            strokeWidth={2}
            type="monotone"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

// ---------------------------------------------------------------- share image

interface ShareInput {
  t: TFn
  lang: 'en' | 'nl'
  colors: ThemeColors
  tournamentName: string
  tournamentIcon: string
  playerName: string
  playerIcon: string
  teamLine: string
  stats: ProfileStats
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let cut = [...text]
  while (cut.length > 1 && ctx.measureText(`${cut.join('')}…`).width > maxWidth) cut = cut.slice(0, -1)
  return `${cut.join('')}…`
}

function drawShareImage(input: ShareInput): HTMLCanvasElement {
  const { t, colors, stats } = input
  const W = 1080
  const H = 1350
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const font = (size: number, weight = 600) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`

  // Background with a soft accent glow.
  ctx.fillStyle = colors.bg
  ctx.fillRect(0, 0, W, H)
  if (/^#[0-9a-f]{6}$/i.test(colors.accent)) {
    const glow = ctx.createRadialGradient(W * 0.8, 120, 40, W * 0.8, 120, 700)
    glow.addColorStop(0, `${colors.accent}55`)
    glow.addColorStop(1, `${colors.accent}00`)
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, W, H)
  }

  ctx.textBaseline = 'middle'
  // Tournament.
  ctx.font = font(64, 400)
  ctx.textAlign = 'left'
  ctx.fillText(input.tournamentIcon, 72, 110)
  ctx.fillStyle = colors.muted
  ctx.font = font(40, 700)
  ctx.fillText(fitText(ctx, input.tournamentName, W - 240), 168, 112)

  // Player card.
  ctx.fillStyle = colors.panel
  roundedRect(ctx, 60, 190, W - 120, 260, 36)
  ctx.fill()
  ctx.font = font(150, 400)
  ctx.textAlign = 'center'
  ctx.fillText(input.playerIcon, 190, 322)
  ctx.textAlign = 'left'
  ctx.fillStyle = colors.text
  ctx.font = font(76, 800)
  ctx.fillText(fitText(ctx, input.playerName, W - 440), 310, 290)
  ctx.fillStyle = colors.muted
  ctx.font = font(36, 500)
  ctx.fillText(fitText(ctx, input.teamLine, W - 440), 310, 370)

  // Tiles.
  const allround = stats.allround
  const tiles: [string, string, string][] = [
    [
      t('profile.allround'),
      allround && allround.rank !== null && allround.total > 0 ? `#${allround.rank}` : '—',
      allround && allround.total > 0 ? `${formatPoints(allround.total)} ${t('common.pts')}` : t('profile.notRanked'),
    ],
    [
      t('profile.bestRound'),
      stats.bestRound ? `${formatPoints(stats.bestRound.points ?? 0)} ${t('common.pts')}` : '—',
      stats.bestRound ? `R${stats.bestRound.round.roundNumber} ${stats.bestRound.round.gameTypeName}` : '',
    ],
    ['Jokers', `${stats.jokersUsed}/${stats.jokersMax}`, t('profile.jokersUsedShort')],
    [t('profile.roundsPlayed'), `${stats.played}/${stats.activeRounds}`, ''],
  ]
  const tileW = (W - 120 - 30) / 2
  const tileH = 200
  tiles.forEach(([label, value, sub], index) => {
    const x = 60 + (index % 2) * (tileW + 30)
    const y = 490 + Math.floor(index / 2) * (tileH + 30)
    ctx.fillStyle = colors.panel
    roundedRect(ctx, x, y, tileW, tileH, 28)
    ctx.fill()
    ctx.textAlign = 'left'
    ctx.fillStyle = colors.muted
    ctx.font = font(30, 600)
    ctx.fillText(fitText(ctx, label.toUpperCase(), tileW - 60), x + 32, y + 46)
    ctx.fillStyle = index === 0 ? colors.accent : colors.text
    ctx.font = font(72, 800)
    ctx.fillText(fitText(ctx, value, tileW - 60), x + 32, y + 116)
    ctx.fillStyle = colors.muted
    ctx.font = font(28, 500)
    ctx.fillText(fitText(ctx, sub, tileW - 60), x + 32, y + 170)
  })

  // Mini rank line.
  const chartX = 60
  const chartY = 960
  const chartW = W - 120
  const chartH = 260
  ctx.fillStyle = colors.panel
  roundedRect(ctx, chartX, chartY, chartW, chartH, 28)
  ctx.fill()
  ctx.fillStyle = colors.muted
  ctx.font = font(28, 600)
  ctx.textAlign = 'left'
  ctx.fillText(t('profile.chartTitle'), chartX + 32, chartY + 40)
  const points = stats.history
  if (points.length >= 2) {
    const maxRank = Math.max(stats.allroundSize, ...points.map((p) => p.rank))
    const left = chartX + 60
    const right = chartX + chartW - 60
    const top = chartY + 90
    const bottom = chartY + chartH - 40
    const px = (i: number) => left + ((right - left) * i) / (points.length - 1)
    const py = (rank: number) => (maxRank <= 1 ? top : top + ((bottom - top) * (rank - 1)) / (maxRank - 1))
    ctx.strokeStyle = colors.accent
    ctx.lineWidth = 6
    ctx.lineJoin = 'round'
    ctx.beginPath()
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(px(i), py(p.rank)) : ctx.lineTo(px(i), py(p.rank))))
    ctx.stroke()
    points.forEach((p, i) => {
      ctx.fillStyle = colors.accent
      ctx.beginPath()
      ctx.arc(px(i), py(p.rank), 12, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = colors.text
      ctx.font = font(24, 700)
      ctx.textAlign = 'center'
      ctx.fillText(`#${p.rank}`, px(i), py(p.rank) - 30 < chartY + 60 ? py(p.rank) + 34 : py(p.rank) - 30)
    })
  } else {
    ctx.fillStyle = colors.muted
    ctx.font = font(30, 500)
    ctx.textAlign = 'center'
    ctx.fillText(t('profile.chartSoon'), W / 2, chartY + chartH / 2 + 10)
  }

  // Date.
  const date = new Date().toLocaleDateString(input.lang === 'nl' ? 'nl-BE' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  ctx.fillStyle = colors.muted
  ctx.font = font(30, 500)
  ctx.textAlign = 'center'
  ctx.fillText(date, W / 2, H - 70)
  return canvas
}

async function shareCanvas(canvas: HTMLCanvasElement, fileName: string, title: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not create the image')
  const file = new File([blob], fileName, { type: 'image/png' })
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
      // Fall through to the download.
    }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}

// ---------------------------------------------------------------- page

export default function ProfilePage() {
  const t = useT()
  const lang = useLang()
  const toast = useToast()
  const { s, c, loaded } = useData()
  const { playerId, player, setPlayerId } = useMe()
  const { busy, run } = useAction()
  const colors = useThemeColors()
  const [pickingIcon, setPickingIcon] = useState(false)
  const [changing, setChanging] = useState(false)
  const [sharing, setSharing] = useState(false)

  const stats = useMemo(
    () => (playerId === null ? null : buildStats(s, c.rankings, c.standings, playerId)),
    [s, c, playerId],
  )

  if (!loaded) return <p className="muted">{t('common.loading')}</p>
  if (!isPublished(s) || !s.tournament) return <NotPublished />
  const tournament = s.tournament
  const players = [...s.players].sort((a, b) => a.name.localeCompare(b.name))

  const select = (
    <label className="field">
      <span className="field-label">{t('header.whoAreYou')}</span>
      <select
        onChange={(event) => {
          setPlayerId(event.target.value ? Number(event.target.value) : null)
          setChanging(false)
        }}
        value={playerId ?? ''}
      >
        <option value="">{t('header.pickName')}</option>
        {players.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  )

  if (playerId === null || !player || !stats) {
    return (
      <div className="stack">
        <PageTitle>{t('nav.profile')}</PageTitle>
        <div className="card stack-sm">
          <p>{t('home.whoIntro')}</p>
          {select}
        </div>
      </div>
    )
  }

  const team = playerTeam(s, playerId)
  const mate = teammateOf(s, playerId)
  const groupId = playerGroupId(s, playerId)
  const group = groupId === null ? undefined : s.groups.find((g) => g.id === groupId)
  const glyphKey = player.iconKey ?? team?.iconKey ?? null
  const teamParts = team
    ? [
        `${getIconGlyph(team.iconKey)} ${team.name}`,
        mate ? t('profile.withMate', { name: mate.name }) : null,
        group?.name ?? null,
      ].filter((part): part is string => !!part)
    : []
  const teamLine = team ? teamParts.join(' · ') : t('profile.noTeam')

  const allround = rankText(t, stats.allround, stats.allroundCount)
  const bestSingle = rankText(t, stats.bestSingle, stats.bestSingleCount)
  const bestTeam = rankText(t, stats.bestTeam, stats.bestTeamCount)

  async function share() {
    if (!stats || !player) return
    setSharing(true)
    try {
      await document.fonts?.ready
      const canvas = drawShareImage({
        t,
        lang,
        colors: readColors(),
        tournamentName: tournament.name,
        tournamentIcon: getIconGlyph(tournament.iconKey),
        playerName: player.name,
        playerIcon: getIconGlyph(glyphKey ?? 'pinball'),
        teamLine,
        stats,
      })
      const safeName = player.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'player'
      const outcome = await shareCanvas(canvas, `${safeName}-result.png`, tournament.name)
      if (outcome === 'downloaded') toast.success(t('profile.downloaded'))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'))
    } finally {
      setSharing(false)
    }
  }

  return (
    <div className="stack">
      <PageTitle
        actions={
          <button className="button button-primary" disabled={sharing} onClick={() => void share()} type="button">
            📤 {t('profile.share')}
          </button>
        }
      >
        {t('nav.profile')}
      </PageTitle>

      <section className="card profile-head">
        <span aria-hidden="true" className="profile-glyph">
          {getIconGlyph(glyphKey ?? 'pinball')}
        </span>
        <div className="profile-head-text stack-sm">
          <div className="row-between">
            <h2 className="profile-name">{player.name}</h2>
            <button className="button button-ghost button-small" onClick={() => setChanging((v) => !v)} type="button">
              {t('common.change')}
            </button>
          </div>
          <span className="muted">{teamLine}</span>
          {changing && select}
          <div className="row">
            <button className="button button-secondary button-small" disabled={busy} onClick={() => setPickingIcon(true)} type="button">
              {t('profile.chooseIcon')}
            </button>
            {player.iconKey !== null && (
              <button
                className="button button-ghost button-small"
                disabled={busy}
                onClick={() => void run(() => api.setPlayerIcon(playerId, null), t('profile.iconSaved'))}
                type="button"
              >
                {t('profile.useTeamIcon')}
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="grid-tiles">
        <StatTile label={t('profile.allround')} {...allround} />
        <StatTile label={t('profile.bestSingle')} {...bestSingle} />
        <StatTile label={t('profile.bestTeam')} {...bestTeam} />
        <StatTile label="Jokers" sub={t('profile.jokersUsedShort')} value={`${stats.jokersUsed}/${stats.jokersMax}`} />
        <StatTile
          label={t('profile.bestRound')}
          sub={stats.bestRound ? `R${stats.bestRound.round.roundNumber} ${stats.bestRound.round.gameTypeName}` : undefined}
          value={stats.bestRound ? `${formatPoints(stats.bestRound.points ?? 0)} ${t('common.pts')}` : '—'}
        />
        <StatTile label={t('profile.roundsPlayed')} value={`${stats.played}/${stats.activeRounds}`} />
      </div>

      <section className="card stack-sm">
        <h3>{t('profile.chartTitle')}</h3>
        {stats.completeRounds >= 2 && stats.history.length >= 2 ? (
          <RankChart colors={colors} history={stats.history} size={stats.allroundSize} />
        ) : (
          <p className="muted">{t('profile.chartSoon')}</p>
        )}
      </section>

      <section className="card stack-sm">
        <h3>{t('profile.roundByRound')}</h3>
        {stats.lines.length === 0 ? (
          <p className="muted">{t('home.noRounds')}</p>
        ) : (
          <ul className="profile-rounds">
            {stats.lines.map((line) => {
              const cancelled = line.round.status === 'cancelled'
              return (
                <li className={`profile-round${cancelled ? ' strike' : ''}`} key={line.round.id}>
                  <span className="profile-round-number">R{line.round.roundNumber}</span>
                  <span className="profile-round-main">
                    <b>{playerRoundTitle(line.round)}</b>
                    <span className="small muted">
                      🎱 {line.round.tableName}
                      {line.result !== null ? ` · ${line.result}` : ` · ${t('profile.notPlayed')}`}
                    </span>
                    {line.ranking?.provisional && !cancelled && <Pill tone="warn">{t('common.provisional')}</Pill>}
                  </span>
                  <span className="profile-round-points">
                    {line.points !== null ? <Points joker={line.joker} value={line.points} /> : <span className="muted">—</span>}
                    {line.rank !== null && <span className="small muted">#{line.rank}</span>}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {pickingIcon && (
        <IconPicker
          onClose={() => setPickingIcon(false)}
          onPick={(key) => {
            setPickingIcon(false)
            void run(() => api.setPlayerIcon(playerId, key), t('profile.iconSaved'))
          }}
          title={t('profile.chooseIcon')}
          value={player.iconKey}
        />
      )}
    </div>
  )
}
