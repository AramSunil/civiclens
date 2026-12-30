import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import ffmpeg from 'ffmpeg-static'
import { nearestSite, siteDistance } from '../server/places.mjs'
import express from 'express'
import sharp from 'sharp'
import { openStore } from '../server/db.mjs'
import { createApi } from '../server/api.mjs'
import { planRoute, optimize } from '../server/route.mjs'
import { visionReady } from '../server/vision.mjs'
import { sceneGroups } from '../server/scan.mjs'
import { distance, DEPOT, urgency } from '../shared.mjs'

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'civiclens-test-'))
  const db = await openStore(dir, false)
  const app = express()
  app.use('/api', createApi(db))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const client = () => {
    let cookie = ''
    return async (path, body, expected = 200) => {
      const multipart = body instanceof FormData
      const r = await fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: multipart ? { cookie } : { cookie, 'Content-Type': 'application/json' },
        body: multipart ? body : body ? JSON.stringify(body) : undefined,
      })
      if (r.headers.has('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]
      const data =
        r.headers.get('content-type') === 'video/mp4'
          ? Buffer.from(await r.arrayBuffer())
          : await r.json()
      assert.equal(r.status, expected, path + ' ' + (data.error || ''))
      return data
    }
  }
  const owner = client()
  const { email, password } = db.credentials.admin
  assert.equal(email, 'admin@gmail.com')
  if (!process.env.CIVICLENS_ADMIN_PASSWORD) assert.equal(password, 'admin123')
  await owner('signin', { email, password, role: 'admin' })
  return { client, owner, base, db }
}
const account = {
  name: 'Test applicant',
  email: 'office@example.test',
  role: 'municipality',
  organization: 'Test city',
  password: 'a-long-test-password',
}
const entry = {
  title: 'Broken road by the park',
  description: 'Damaged asphalt',
  coords: DEPOT,
  category: 'Roads',
  place: 'Park Avenue',
  impact: 'Major',
  context: 'Busy road',
}
async function jpeg(color) {
  return (
    'data:image/jpeg;base64,' +
    (
      await sharp({ create: { width: 400, height: 350, channels: 3, background: color } })
        .jpeg()
        .toBuffer()
    ).toString('base64')
  )
}
test('municipality stays locked through signup, login, rejection and revocation', async (t) => {
  const { client, owner } = await fixture(t)
  const office = client(),
    guest = client()
  assert.equal((await guest('state')).accounts, undefined)
  await guest('signup', { ...account, role: 'admin' }, 400)
  const applicant = await office('signup', { ...account, access: 'approved' })
  assert.equal(applicant.access, 'pending')
  const path = 'accounts/' + applicant.id
  await office(path, { access: 'approved' }, 403)
  await office('route', {}, 403)
  await office('reports/1/status', { status: 'In progress' }, 403)
  await owner(path, { access: 'rejected' })
  await office('signout', {})
  await office('signin', { ...account, password: 'invalidpass' }, 401)
  await office('signin', { ...account, role: 'admin' }, 403)
  assert.equal((await office('signin', account)).access, 'rejected')
  await office('route', {}, 403)
  await owner(path, { access: 'approved' })
  assert.equal((await office('state')).user.access, 'approved')
  await office('route', { ids: [], start: DEPOT }, 400)
  await owner(path, { access: 'revoked' })
  assert.equal((await office('state')).user, null)
  await office('route', {}, 401)
  assert.equal((await owner('state')).accessLog.length, 3)
})
test('resident report, duplicate choice, one vote, crew evidence and admin verification', async (t) => {
  const { client, owner, base } = await fixture(t)
  const resident = client(),
    office = client()
  await resident('signup', { ...account, email: 'resident@example.test', role: 'resident' })
  await resident('signup', { ...account, email: 'RESIDENT@example.test', role: 'resident' }, 409)
  const user = await office('signup', account)
  await owner('accounts/' + user.id, { access: 'approved' })
  await resident('reports', { ...entry, coords: [91, 45] }, 400)
  await office('reports', entry, 403)
  const image = await jpeg('#586877')
  const { id } = await resident('reports', { ...entry, image })
  await resident('reports', entry, 409)
  await resident('reports', { ...entry, distinct: true })
  const path = 'reports/' + id
  await resident(path + '/vote', { vote: true })
  await resident(path + '/vote', { vote: true })
  const r = (await resident('state')).reports.find((r) => r.id === id)
  assert.equal(r.votes, 1)
  assert.equal(r.mine, 1)
  assert.equal((await fetch(base + 'photos/' + r.photo)).headers.get('content-type'), 'image/webp')
  assert.equal((await client()('state')).reports[0].mine, 0)
  await resident(path + '/status', { status: 'Resolved' }, 403)
  await office(path + '/status', { status: 'Resolved', quantity: 1 }, 409)
  await owner(path + '/status', { status: 'Resolved' }, 409)
  await office(path + '/status', { status: 'In progress', quantity: 3 })
  await office(path + '/status', { status: 'In review', quantity: 3 }, 400)
  await office(path + '/status', { status: 'In review', quantity: 3, image }, 400)
  await office(path + '/status', { status: 'In review', quantity: 3, image: await jpeg('white') })
  await owner(path + '/status', { status: 'In progress' }, 400)
  await owner(path + '/status', { status: 'In progress', note: 'Please fix the edge' })
  await office(path + '/status', { status: 'In review', quantity: 4, image: await jpeg('blue') })
  await owner(path + '/status', { status: 'Resolved' })
  const events = await resident(path + '/events')
  assert.equal(events.length, 6)
  assert.equal(events[0].status, 'Resolved')
  const updates = (await resident('state')).updates
  assert.equal(updates[0].report, id)
  assert.equal(updates[0].status, 'Resolved')
  assert.equal((await client()('state')).updates, undefined)
  assert.ok(events[1].photo)
  await resident(path + '/vote', { vote: true }, 409)
  await office('route', { ids: [id], start: DEPOT }, 409)
  await owner('rates', { category: 'Roads', rate: 300 })
  assert.equal((await resident('state')).reports[0].rate, 300)
  await resident('rates', { category: 'Roads', rate: 50 }, 403)
})
test('route result equals exhaustive search for directed open and closed trips', () => {
  function permutations(list) {
    return !list.length
      ? [[]]
      : list.flatMap((item) =>
          permutations(list.filter((i) => i !== item)).map((part) => [item, ...part]),
        )
  }
  for (const n of [1, 2, 4, 6, 7]) {
    const costs = Array.from({ length: n + 1 }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) =>
        i === j ? 0 : ((i * 31 + j * 71 + i * j * 7) % 53) + 1,
      ),
    )
    const choices = permutations(Array.from({ length: n }, (_, i) => i + 1))
    for (const round of [true, false]) {
      const cost = (path) =>
        path.reduce((v, p, i) => v + costs[path[i - 1] || 0][p], 0) +
        (round ? costs[path.at(-1)][0] : 0)
      const solution = optimize(costs, round)
      assert.equal(new Set(solution.order).size, n)
      assert.equal(cost(solution.order), Math.min(...choices.map(cost)))
      assert.equal(solution.total, cost(solution.order))
    }
  }
  assert.equal(optimize(Array.from({ length: 13 }, () => Array(13).fill(1))).order.length, 12)
  assert.throws(() => optimize(Array(14)))
})
test('road geometry and estimates use the correct stop IDs and units', async () => {
  const stops = [
    { id: 53, lat: 9.971, lng: 76.28 },
    { id: 78, lat: 9.98, lng: 76.29 },
  ]
  const fake = async (url) =>
    url.startsWith('table')
      ? {
          durations: [
            [0, 9, 3],
            [5, 0, 4],
            [2, 1, 0],
          ],
        }
      : {
          routes: [
            {
              distance: 100,
              duration: 4,
              legs: [
                { distance: 75, duration: 3 },
                { distance: 25, duration: 1 },
              ],
              geometry: {
                coordinates: [
                  [76, 9],
                  [77, 8],
                ],
              },
            },
          ],
        }
  const result = await planRoute(DEPOT, stops, false, fake)
  assert.deepEqual(result.ids, [78, 53])
  assert.deepEqual(result.geometry[0], [9, 76])
  assert.equal(result.mode, 'driving')
  assert.equal(result.savedSeconds, 9)
  assert.equal((await planRoute(DEPOT, stops, true, fake)).savedSeconds, 6)
  const fallback = await planRoute(DEPOT, stops, true, async () => {
    throw new Error('No network')
  })
  assert.equal(fallback.mode, 'direct')
  assert.ok(fallback.savedMetres < 0.01)
  assert.equal(fallback.legs.length, 3)
  assert.deepEqual(fallback.geometry.at(-1), DEPOT)
  assert.ok(distance(DEPOT, [9.972, 76.27856]) < 2)
})
test('priority score is capped and traceable', () => {
  const result = urgency({
    context: 'Near a school or hospital',
    impact: 'Major',
    votes: 758,
    created: Date.now() - 20 * 86400000,
  })
  assert.equal(result.score, 100)
  assert.equal(
    result.score,
    Object.values(result.factors).reduce((a, b) => a + b, 0),
  )
})
test(
  'local vision screens the same masked photo as a possible duplicate',
  { skip: !visionReady() },
  async (t) => {
    const { client } = await fixture(t)
    const resident = client()
    await resident('signup', { ...account, role: 'resident' })
    const image =
      'data:image/jpeg;base64,' +
      (
        await sharp('public/examples.webp')
          .extract({ width: 620, height: 620, top: 0, left: 0 })
          .jpeg()
          .toBuffer()
      ).toString('base64')
    const { id } = await resident('reports', { coords: DEPOT, image })
    const item = (await resident('state')).reports[0]
    assert.equal(item.category, 'Roads')
    assert.ok(item.title && item.place)
    const suggestion = await resident('screen', { image, coords: DEPOT })
    assert.equal(suggestion.category, 'Roads')
    assert.equal(suggestion.match, id)
    assert.equal((await resident('screen', { image, coords: [10, 75] })).match, null)
  },
)

test('the same cookie jar can hold independent admin and resident tabs', async (t) => {
  const { base } = await fixture(t)
  const jar = new Map()
  async function call(key, path, body) {
    const headers = {
      'Content-Type': 'application/json',
      'X-Civic-Tab': key.repeat(32),
      cookie: [...jar.values()].join('; '),
    }
    const r = await fetch(base + path, {
      headers,
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
    })
    assert.equal(r.status, 200)
    const cookie = r.headers.get('set-cookie')?.split(';')[0]
    if (cookie) jar.set(key, cookie)
    return r.json()
  }
  await call('a', 'signin', {
    email: 'admin@gmail.com',
    password: process.env.CIVICLENS_ADMIN_PASSWORD || 'admin123',
    role: 'admin',
  })
  assert.equal((await call('b', 'state')).user, null)
  await call('b', 'signup', { ...account, role: 'resident' })
  assert.equal((await call('a', 'state')).user.role, 'admin')
  assert.equal((await call('b', 'state')).user.role, 'resident')
  await call('a', 'signout', {})
  assert.equal((await call('a', 'state')).user, null)
  assert.equal((await call('b', 'state')).user.role, 'resident')
})

test('200 m priority threshold, campus interiors and edges use geographic distances', () => {
  const site = ['school', 'Example school', [[0, 0]]]
  const at = (metres) => [((metres / 6371000) * 180) / Math.PI, 0]
  assert.equal(nearestSite(at(199.99), [site]).kind, 'school')
  assert.equal(nearestSite(at(200.01), [site]), null)
  const campus = [
    [0, 0],
    [0, 0.01],
    [0.01, 0.01],
    [0.01, 0],
    [0, 0],
  ]
  assert.equal(siteDistance([0.005, 0.005], campus), 0)
  assert.ok(Math.abs(siteDistance([0.005, 0.011], campus) - 111) < 1)
  const base = { impact: 'Minor', context: 'Local street', created: Date.now(), votes: 0 }
  assert.equal(urgency(base).label, 'Low')
  assert.equal(urgency({ ...base, site: nearestSite(at(195), [site]) }).label, 'High')
})

test('server independently detects schools and hospitals and requires no typed fields', async (t) => {
  const { client } = await fixture(t)
  const user = client()
  await user('signup', { ...account, role: 'resident' })
  await user('reports', { coords: DEPOT }, 400)
  for (const [kind, coords] of [
    ['school', [9.9817, 76.2802]],
    ['hospital', [9.971, 76.2786]],
  ]) {
    const info = await user('place', { coords })
    assert.equal(info.site.kind, kind)
    const { id } = await user('reports', { coords, image: await jpeg('gray') })
    const r = (await user('state')).reports.find((item) => item.id === id)
    assert.equal(r.site.kind, kind)
    assert.equal(urgency(r).label, 'High')
    assert.ok(r.photo && r.title && r.place)
  }
  const { id } = await user('reports', {
    coords: [9.9781, 76.2843],
    context: 'Near a school or hospital',
    site: { kind: 'school' },
    image: await jpeg('red'),
  })
  const r = (await user('state')).reports.find((item) => item.id === id)
  assert.equal(r.site, null)
  assert.equal(urgency(r).label, 'Medium')
})

test('video-only upload stores a silent clip for the reporter and staff', async (t) => {
  const { client, owner } = await fixture(t)
  const user = client(),
    other = client()
  await user('signup', { ...account, role: 'resident' })
  await other('signup', { ...account, email: 'second@example.test', role: 'resident' })
  const original = execFileSync(
    ffmpeg,
    [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=180x120:rate=10',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '0.8',
      '-c:v',
      'libx264',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { windowsHide: true },
  )
  function body(data) {
    const form = new FormData()
    form.append('report', JSON.stringify({ coords: DEPOT }))
    form.append('clip', new Blob([data], { type: 'video/mp4' }), 'street.mp4')
    return form
  }
  await user('reports', body('not a video'), 400)
  const { id } = await user('reports', body(original))
  const item = (await user('state')).reports[0]
  assert.equal(item.video, 1)
  assert.equal(item.photo, null)
  const path = 'reports/' + id + '/clip'
  const clip = await user(path)
  assert.ok(clip.includes('vide') && !clip.includes('soun'))
  assert.deepEqual(await owner(path), clip)
  await client()(path, undefined, 403)
  await other(path, undefined, 403)
})

test('group repeated frames but preserve distinct scenes of the same category', () => {
  const shots = [
    [1, 0],
    [1, 0],
    [0, 1],
    [0, 1],
    [1, 0],
    [1, 0],
  ].map((vector, at) => ({ vector, at, category: 'Roads' }))
  assert.deepEqual(
    sceneGroups(shots)
      .map((f) => f.vector)
      .sort((a, b) => b[0] - a[0]),
    [
      [1, 0],
      [0, 1],
    ],
  )
  assert.equal(sceneGroups(shots.map((f) => ({ ...f, category: 'Other' }))).length, 0)
})

test('one scan creates separate reports, timestamps, priorities and permissions in a single transaction', async (t) => {
  const { client, owner, db } = await fixture(t)
  const resident = client(),
    guest = client(),
    other = client(),
    office = client()
  await resident('signup', { ...account, role: 'resident', email: 'u@example.test' })
  await other('signup', { ...account, role: 'resident', email: 'b@example.test' })
  const user = await office('signup', account)
  function upload(file) {
    const form = new FormData()
    form.append(
      'clip',
      new Blob([readFileSync('public/gps-samples/' + file)], { type: 'video/mp4' }),
      file,
    )
    return form
  }
  const sample = '05-three-issues.mp4'
  await guest('scan-clip', upload(sample), 401)
  await office('scan-clip', upload(sample), 403)
  const scan = await resident('scan-clip', upload(sample))
  assert.equal(scan.duration, 12)
  if (visionReady()) {
    assert.equal(scan.automatic, true)
    assert.deepEqual(
      scan.issues.map((i) => [i.category, i.at]),
      [
        ['Roads', 2],
        ['Waste', 6],
        ['Drainage', 10],
      ],
    )
  }
  assert.ok(scan.issues[0].thumb.startsWith('data:image/jpeg;base64,'))
  assert.equal(db.one('SELECT COUNT(*) AS n FROM clips').n, 0)
  const issues = [
    { at: 2, category: 'Roads', coords: [9.9719, 76.28] },
    { at: 6, category: 'Waste', coords: [9.976, 76.2796] },
    { at: 10, category: 'Drainage', coords: [9.977, 76.284] },
  ]
  const body = { clipKey: scan.key, issues }
  await other('reports', body, 410)
  await resident('reports', { ...body, issues: [...issues, { ...issues[0], at: 12 }] }, 400)
  await resident(
    'reports',
    { ...body, issues: [...issues, { ...issues[1], coords: [99, 20] }] },
    400,
  )
  await resident('reports', { ...body, issues: Array(13).fill(issues[0]) }, 400)
  assert.equal(
    (await resident('reports', { ...body, issues: [...issues, issues[2]] }, 409)).index,
    3,
  )
  assert.equal((await owner('state')).reports.length, 0)
  const { ids } = await resident('reports', body)
  assert.equal(new Set(ids).size, 3)
  await resident('reports', body, 410)
  assert.equal(db.one('SELECT COUNT(*) AS n FROM clips').n, 1)
  const saved = (await resident('state')).reports.sort((a, b) => a.id - b.id)
  assert.deepEqual(
    saved.map((r) => r.videoAt),
    [2, 6, 10],
  )
  assert.deepEqual(
    saved.map((r) => r.videoGroup),
    [ids[0], ids[0], ids[0]],
  )
  assert.deepEqual(
    saved.map((r) => urgency(r).label),
    ['High', 'High', 'Medium'],
  )
  assert.ok(
    (await guest('state')).reports.every(
      (r) => r.video === 1 && !r.photo && !('videoGroup' in r) && !('videoAt' in r),
    ),
  )
  const path = (i) => 'reports/' + ids[i] + '/clip'
  await other(path(2), undefined, 403)
  await office(path(1), undefined, 403)
  await owner('accounts/' + user.id, { access: 'approved' })
  assert.deepEqual(await office(path(1)), await resident(path(0)))
  assert.deepEqual(await owner(path(2)), await office(path(0)))
  await office('reports/' + ids[1] + '/status', { status: 'In progress', quantity: 1 })
  assert.deepEqual(
    (await office('state')).reports.sort((a, b) => a.id - b.id).map((r) => r.status),
    ['Reported', 'In progress', 'Reported'],
  )
  const second = await resident('scan-clip', upload('03-street-drain.mp4'))
  assert.equal(second.issues.length, 1)
  await resident('reports', { clipKey: second.key, issues: [issues[0]] }, 409)
  await resident('discard-clip', { key: second.key })
  await resident('reports', { clipKey: second.key, issues: [issues[0]] }, 410)
})
