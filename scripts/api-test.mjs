// End-to-end API test against a LOCAL server (wrangler pages dev on the local D1).
// It creates and finally deletes a test tournament, so it refuses non-local URLs.
// Usage: npm run build && npm run pages:dev   (other terminal)   then   npm run test:api
import assert from 'node:assert/strict'

const BASE = process.env.API_BASE ?? 'http://127.0.0.1:8788'
const host = new URL(BASE).hostname
if (!['127.0.0.1', 'localhost'].includes(host)) {
  console.error('Refusing to run against a non-local server.')
  process.exit(1)
}
const EVENT_PASSWORD = process.env.EVENT_PASSWORD ?? 'local-event-pass'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'local-admin-pass'

function client() {
  const jar = new Map()
  return async function call(method, path, body, expectStatus) {
    const headers = { Origin: BASE }
    if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(';')
      const [name, value] = pair.split('=')
      if (value === '' || /max-age=0/i.test(line)) jar.delete(name)
      else jar.set(name, value)
    }
    const text = await res.text()
    const data = text ? JSON.parse(text) : null
    if (expectStatus !== undefined) {
      assert.equal(res.status, expectStatus, `${method} ${path} → ${res.status} ${text}`)
    } else if (!res.ok) {
      throw new Error(`${method} ${path} → ${res.status} ${text}`)
    }
    return data
  }
}

let passed = 0
async function step(name, fn) {
  await fn()
  passed += 1
  console.log(`  ✓ ${name}`)
}

const admin = client()
const player = client()
const anon = client()

await step('anonymous requests are refused', async () => {
  await anon('GET', '/api/state', undefined, 401)
})
await step('admin and event login', async () => {
  await admin('POST', '/api/auth/event', { password: EVENT_PASSWORD })
  await admin('POST', '/api/auth/admin', { password: ADMIN_PASSWORD })
  await player('POST', '/api/auth/event', { password: EVENT_PASSWORD })
  await player('POST', '/api/auth/event', { password: 'wrong' }, 401)
})

let s = await admin('GET', '/api/state')
if (s.tournament) {
  console.error('A tournament already exists in the local database; delete it first.')
  process.exit(1)
}

await step('create a draft tournament with players, teams and groups', async () => {
  await admin('POST', '/api/tournament', { name: 'API test', iconKey: 'trophy' }, 201)
  for (const name of ['Ann', 'Bob', 'Cas', 'Dee']) await admin('POST', '/api/players', { name }, 201)
  s = await admin('GET', '/api/state')
  const [a, b, c, d] = s.players.map((p) => p.id)
  await admin('POST', '/api/teams', { name: '', colorHex: '#ff0000', iconKey: 'fire', player1Id: a, player2Id: b }, 201)
  await admin('POST', '/api/teams', { name: '', colorHex: '#0000ff', iconKey: 'star', player1Id: c, player2Id: d }, 201)
  await admin('POST', '/api/groups', {}, 201)
  s = await admin('GET', '/api/state')
  await admin('PATCH', `/api/groups/${s.groups[0].id}`, { teamIds: s.teams.filter((t) => !t.isDummy).map((t) => t.id), confirm: true })
  s = await admin('GET', '/api/state')
  assert.equal(s.groups[0].teamIds.length, 2)
})

await step('players see nothing of a draft', async () => {
  const ps = await player('GET', '/api/state')
  assert.equal(ps.tournament, null)
  assert.equal(ps.players.length, 0)
})

await step('create Single and Duo rounds', async () => {
  const types = s.gameTypes
  const single = types.find((t) => t.ruleKind === 'one_ball')
  const duo = types.find((t) => t.ruleKind === 'duo_switch') ?? types.find((t) => t.playType === 'duo')
  const table = s.tables[0]
  assert.ok(single && duo && table, 'seed the local libraries first (npm run db:seed)')
  for (const gt of [single, duo]) {
    await admin('POST', '/api/rounds', {
      gameTypeId: gt.id, tableId: table.id, extraBallRule: gt.extraBallDefault, targetScore: null,
      jokerEligible: true, roundSettings: {}, notes: '',
    }, 201)
  }
  s = await admin('GET', '/api/state')
  assert.equal(s.rounds.length, 2)
})

await step('publish', async () => {
  await admin('POST', '/api/tournament/publish', { confirm: true })
  await admin('PATCH', '/api/tournament/jokers', { jokerAllocationOpen: true, maxJokersPerPlayer: 1 })
  await admin('PATCH', '/api/tournament/comments', { enabled: true })
  s = await player('GET', '/api/state')
  assert.equal(s.tournament.status, 'published')
})

const [r1, r2] = [...s.rounds].sort((x, y) => x.roundNumber - y.roundNumber)
const groupId = s.groups[0].id
const [ann, bob, cas, dee] = [...s.players].sort((x, y) => x.id - y.id)

await step('Joker allocation, including the Duo teammate limit', async () => {
  await player('PUT', `/api/players/${ann.id}/jokers`, { roundIds: [r1.id] })
  // Duo round would give Bob (teammate) a Joker too; Ann is over the max of 1.
  await player('PUT', `/api/players/${ann.id}/jokers`, { roundIds: [r1.id, r2.id] }, 400)
  await player('PUT', `/api/players/${cas.id}/jokers`, { roundIds: [r2.id] })
  s = await player('GET', '/api/state')
  assert.deepEqual(s.jokers.filter((j) => j.roundId === r2.id).map((j) => j.playerId).sort(), [cas.id, dee.id].sort())
  // Dee now has the Duo Joker: a Single Joker for Dee would exceed the max.
  await player('PUT', `/api/players/${dee.id}/jokers`, { roundIds: [r1.id, r2.id] }, 400)
})

await step('score draft, confirm with results, points and Joker', async () => {
  const results = [
    { playerId: ann.id, teamId: null, rawScore: 4_000_000, rawTimeMs: null, isFailure: false, notes: null },
    { playerId: bob.id, teamId: null, rawScore: 3_000_000, rawTimeMs: null, isFailure: false, notes: null },
    { playerId: cas.id, teamId: null, rawScore: 3_000_000, rawTimeMs: null, isFailure: false, notes: null },
    { playerId: dee.id, teamId: null, rawScore: 1_000_000, rawTimeMs: null, isFailure: false, notes: null },
  ]
  await player('PUT', `/api/rounds/${r1.id}/groups/${groupId}/scores`, { results: results.slice(0, 2) })
  await player('POST', `/api/rounds/${r1.id}/groups/${groupId}/confirm`, { confirm: true, results })
  s = await player('GET', '/api/state')
  const rg = s.roundGroups.find((x) => x.roundId === r1.id && x.groupId === groupId)
  assert.equal(rg.status, 'confirmed')
  assert.equal(rg.playingOrder.length, 4)
  const row = (id) => s.standings.allround.find((x) => x.key === `p${id}`)
  // N = 4 (2 complete teams × 2). Ann 4 × 1.5 = 6; Bob and Cas tie at 3; Dee 1.
  assert.equal(row(ann.id).cells[r1.id].points, 6)
  assert.equal(row(bob.id).cells[r1.id].points, 3)
  assert.equal(row(cas.id).cells[r1.id].points, 3)
  assert.equal(row(dee.id).cells[r1.id].points, 1)
  // Jokers on a started round cannot be changed.
  await player('PUT', `/api/players/${ann.id}/jokers`, { roundIds: [] }, 409)
})

await step('confirmed groups need admin correction; reopen, cancel and restore', async () => {
  await player('PUT', `/api/rounds/${r1.id}/groups/${groupId}/scores`, { results: [] }, 409)
  const results = [ann, bob, cas, dee].map((p, i) => ({
    playerId: p.id, teamId: null, rawScore: (i + 1) * 1_000_000, rawTimeMs: null, isFailure: false, notes: null,
  }))
  await player('POST', `/api/rounds/${r1.id}/groups/${groupId}/corrections`, { confirm: true, results }, 403)
  await admin('POST', `/api/rounds/${r1.id}/groups/${groupId}/corrections`, { confirm: true, results })
  await admin('POST', `/api/rounds/${r1.id}/groups/${groupId}/reopen`, { confirm: true })
  s = await admin('GET', '/api/state')
  assert.equal(s.roundGroups.find((x) => x.roundId === r1.id).status, 'in_progress')
  await admin('POST', `/api/rounds/${r2.id}/groups/${groupId}/cancel`, { confirm: true })
  s = await admin('GET', '/api/state')
  assert.equal(s.jokers.filter((j) => j.roundId === r2.id).length, 0, 'cancel returns Jokers')
  await admin('POST', `/api/rounds/${r2.id}/groups/${groupId}/restore`, { confirm: true })
  s = await admin('GET', '/api/state')
  assert.equal(s.roundGroups.find((x) => x.roundId === r2.id).status, 'not_started')
})

await step('comments: limit, length and admin delete', async () => {
  await player('POST', '/api/comments', { body: '   ' }, 400)
  await player('POST', '/api/comments', { body: 'x'.repeat(256) }, 400)
  await player('POST', '/api/comments', { body: 'Great game!\n\n\n\nGo team', playerId: ann.id }, 201)
  await player('POST', '/api/comments', { body: 'Again' }, 429)
  s = await admin('GET', '/api/state')
  assert.equal(s.comments[0].body, 'Great game!\n\nGo team')
  await player('DELETE', `/api/comments/${s.comments[0].id}`, { confirm: true }, 403)
  await admin('DELETE', `/api/comments/${s.comments[0].id}`, { confirm: true })
})

await step('settings, TV config and podium ceremony keep unknown keys valid', async () => {
  await admin('PATCH', '/api/settings', { playerThemeDefault: 'nope' }, 400)
  await admin('PATCH', '/api/settings', { tvTheme: 'white' })
  const tv = { ...s.settings.tv, views: [] }
  await admin('PATCH', '/api/settings', { tv }, 400)
  await admin('PATCH', '/api/settings', { tv: { ...s.settings.tv, maxEntries: 20 } })
  await admin('PUT', '/api/ceremony', { ceremony: { view: 'allround', revealed: 2 } })
  s = await admin('GET', '/api/state')
  assert.equal(s.settings.tvTheme, 'white')
  assert.equal(s.settings.tv.maxEntries, 20)
  assert.deepEqual(s.settings.ceremony, { view: 'allround', revealed: 2 })
  await admin('PUT', '/api/ceremony', { ceremony: null })
})

await step('player icon, push key and ETag', async () => {
  await player('PUT', `/api/players/${ann.id}/icon`, { iconKey: 'rocket' })
  await player('PUT', `/api/players/${ann.id}/icon`, { iconKey: 'Bad Key!' }, 400)
  const key = await player('GET', '/api/push/key')
  assert.match(key.publicKey, /^[A-Za-z0-9_-]{80,}$/)
  const again = await player('GET', '/api/push/key')
  assert.equal(again.publicKey, key.publicKey, 'VAPID keys are never regenerated')
  await player('POST', '/api/push/subscribe', {
    playerId: ann.id, lang: 'en', subscription: { endpoint: 'http://insecure.example/x', keys: { p256dh: 'a', auth: 'b' } },
  }, 400)
})

await step('password change validation', async () => {
  await admin('POST', '/api/auth/password', {
    kind: 'admin', currentPassword: 'wrong', newPassword: 'abcdefgh', repeatPassword: 'abcdefgh',
  }, 400)
  await admin('POST', '/api/auth/password', {
    kind: 'admin', currentPassword: ADMIN_PASSWORD, newPassword: EVENT_PASSWORD, repeatPassword: EVENT_PASSWORD,
  }, 400)
})

await step('delete the test tournament', async () => {
  const { deleteToken } = await admin('POST', '/api/tournament/delete-token', { confirm: true })
  await admin('DELETE', '/api/tournament', { confirm: true, name: 'API test', deleteToken })
  s = await admin('GET', '/api/state')
  assert.equal(s.tournament, null)
})

console.log(`\n${passed} API checks passed.`)
