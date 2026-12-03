// Admin → Podium (13.7): runs the prize ceremony on the TV. State lives in
// settings_json.ceremony; the TV only mirrors it.
import { useState } from 'react'
import { useAction, useData } from '../../app/context'
import { Card, ConfirmDialog, EmptyState, Glyph, Pill, ProgressBar } from '../../components/ui'
import { api } from '../../lib/api'
import { podiumPage, type PodiumPage as PodiumPageData, type PodiumPlace } from '../../shared/compute'
import { formatPoints, medal } from '../../shared/format'
import { CEREMONY_VIEWS, type CeremonyState, type CeremonyView } from '../../shared/model'
import { PODIUM_LABELS } from '../tv/podiumLabels'
import '../../styles/reports.css'

const PLACE_LABEL: Record<1 | 2 | 3, string> = { 1: '1st', 2: '2nd', 3: '3rd' }

/** Reveal order is 3rd → 2nd → 1st: revealed = 1 shows 3rd place. */
function placeForStep(step: number): 1 | 2 | 3 {
  return (4 - step) as 1 | 2 | 3
}

function names(place: PodiumPlace | undefined): string {
  if (!place || place.entries.length === 0) return 'nobody (place skipped)'
  return place.entries.map((e) => e.name).join(', ')
}

function valueText(view: CeremonyView, value: number): string {
  return view === 'achievements' ? `🏅 ${value}` : `${formatPoints(value)} pts`
}

function PlacePreview({ page }: { page: PodiumPageData }) {
  const empty = page.places.every((p) => p.entries.length === 0)
  if (empty) return <p className="muted">No ranking yet</p>
  return (
    <ul className="podium-preview-list">
      {page.places.map((place) => (
        <li key={place.place}>
          <span className="podium-preview-medal">{medal(place.place)}</span>
          {place.entries.length === 0 ? (
            <span className="muted">—</span>
          ) : (
            <span className="stack-sm">
              {place.entries.map((e) => (
                <span key={e.key}>
                  <Glyph iconKey={e.iconKey} /> <b>{e.name}</b>
                  {e.members.length > 0 && <span className="muted small"> ({e.members.join(' & ')})</span>}{' '}
                  <span className="muted">{valueText(page.view, e.value)}</span>
                </span>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

export default function PodiumPage() {
  const { s } = useData()
  const { busy, run } = useAction()
  const [confirmEnd, setConfirmEnd] = useState(false)
  const ceremony = s.settings.ceremony
  const pages = CEREMONY_VIEWS.map((view) => podiumPage(s, s.standings, view))
  const set = (next: CeremonyState | null) => run(() => api.setCeremony(next))

  if (!s.tournament) {
    return (
      <div className="stack">
        <h1>Podium</h1>
        <EmptyState title="No tournament yet" />
      </div>
    )
  }

  if (!ceremony) {
    return (
      <div className="stack">
        <h1>Podium</h1>
        <Card>
          <div className="stack">
            <p>
              The prize ceremony shows four pages on the TV scoreboard, in this order: Best Allround, Best Duo, Best Single
              and Most achievements. Each page shows only the top 3 places, revealed 3rd → 2nd → 1st, one click at a time.
              Ties share a place, and a place can be skipped. Most achievements ranks by count; ties are broken by rarity
              points (Common 1, Uncommon 2, Rare 3, Very rare 4).
            </p>
            {s.tournament.status !== 'published' && (
              <div className="notice notice-warn">
                The TV only shows the podium once the tournament is published.
              </div>
            )}
            {s.tournament.status === 'published' && (
              <p className="muted small">The TV only shows the podium once the tournament is published.</p>
            )}
            <div className="row">
              <button
                className="button button-primary button-large"
                disabled={busy}
                onClick={() => void set({ view: 'allround', revealed: 0 })}
                type="button"
              >
                ▶ Start with Best Allround
              </button>
              {CEREMONY_VIEWS.slice(1).map((view) => (
                <button
                  className="button button-secondary"
                  disabled={busy}
                  key={view}
                  onClick={() => void set({ view, revealed: 0 })}
                  type="button"
                >
                  Start at {PODIUM_LABELS[view]}
                </button>
              ))}
            </div>
          </div>
        </Card>
        <Card title="Preview (admin only)">
          <div className="grid-2">
            {pages.map((page) => (
              <div className="podium-preview-card" key={page.view}>
                <h3>{PODIUM_LABELS[page.view]}</h3>
                <PlacePreview page={page} />
              </div>
            ))}
          </div>
        </Card>
      </div>
    )
  }

  const index = CEREMONY_VIEWS.indexOf(ceremony.view)
  const page = pages[index]
  const done = ceremony.revealed >= 3
  const nextView = CEREMONY_VIEWS[index + 1]
  const prevView = CEREMONY_VIEWS[index - 1]
  const nextPlace = done ? null : placeForStep(ceremony.revealed + 1)

  function advance() {
    if (!ceremony) return
    if (!done) void set({ view: ceremony.view, revealed: (ceremony.revealed + 1) as CeremonyState['revealed'] })
    else if (nextView) void set({ view: nextView, revealed: 0 })
  }

  function back() {
    if (!ceremony) return
    if (ceremony.revealed > 0) void set({ view: ceremony.view, revealed: (ceremony.revealed - 1) as CeremonyState['revealed'] })
    else if (prevView) void set({ view: prevView, revealed: 3 })
  }

  return (
    <div className="stack">
      <h1>Podium</h1>
      <Card>
        <div className="stack">
          <div className="row-between">
            <h2>
              Page {index + 1} of {CEREMONY_VIEWS.length} — {PODIUM_LABELS[ceremony.view]}
            </h2>
            <Pill filled tone="accent">
              ● Live on TV
            </Pill>
          </div>
          <div className="stack-sm">
            <span className="muted">
              {ceremony.revealed} of 3 places revealed
            </span>
            <ProgressBar label="Places revealed" max={3} value={ceremony.revealed} />
          </div>
          {nextPlace ? (
            <p>
              <b>Next: {PLACE_LABEL[nextPlace]} place</b> — {names(page.places.find((p) => p.place === nextPlace))}
            </p>
          ) : (
            <p className="muted">This page is complete.{nextView ? '' : ' This was the last page.'}</p>
          )}
          <div className="row">
            {!done ? (
              <button className="button button-primary button-large" disabled={busy} onClick={advance} type="button">
                Reveal {nextPlace ? PLACE_LABEL[nextPlace] : ''} place ▶
              </button>
            ) : nextView ? (
              <button className="button button-primary button-large" disabled={busy} onClick={advance} type="button">
                Next page: {PODIUM_LABELS[nextView]} ▶
              </button>
            ) : null}
            <button
              className="button button-secondary"
              disabled={busy || (ceremony.revealed === 0 && !prevView)}
              onClick={back}
              type="button"
            >
              ◀ Back one
            </button>
            <button
              className="button button-secondary"
              disabled={busy || !prevView}
              onClick={() => prevView && void set({ view: prevView, revealed: 0 })}
              type="button"
            >
              ⏮ Previous page
            </button>
            {CEREMONY_VIEWS.filter((v) => v !== ceremony.view).map((view) => (
              <button
                className="button button-ghost button-small"
                disabled={busy}
                key={view}
                onClick={() => void set({ view, revealed: 0 })}
                type="button"
              >
                Skip to {PODIUM_LABELS[view]}
              </button>
            ))}
            <button className="button button-danger" disabled={busy} onClick={() => setConfirmEnd(true)} type="button">
              End podium
            </button>
          </div>
        </div>
      </Card>
      <Card title={`On this page: ${PODIUM_LABELS[ceremony.view]}`}>
        <PlacePreview page={page} />
        <p className="muted small">An empty place still takes one reveal step (it is shown as skipped).</p>
      </Card>
      {confirmEnd && (
        <ConfirmDialog
          busy={busy}
          confirmLabel="End podium"
          danger
          onCancel={() => setConfirmEnd(false)}
          onConfirm={() => {
            setConfirmEnd(false)
            void set(null)
          }}
          title="End the podium?"
        >
          <p>The TV returns to the normal scoreboard.</p>
        </ConfirmDialog>
      )}
    </div>
  )
}
