import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DEPOT, distance } from '../shared.mjs'
import { mapsLinks } from '../src/directions.mjs'
import { localCheck } from '../server/places.mjs'
import { mediaLocation, movieLocation, isoLocation } from '../src/mediaLocation.mjs'

test('Google Maps keeps each stop, order, connecting origins and optional return', () => {
  for (const mobile of [false, true])
    for (const round of [true, false])
      for (let size = 1; size <= 12; size++) {
        const points = Array.from({ length: size }, (_, i) => [9 + i / 100, -76 - i / 100])
        if (round) points.push(DEPOT)
        const links = mapsLinks(DEPOT, points, mobile)
        assert.equal(links.length, Math.ceil(points.length / (mobile ? 4 : 10)))
        const visited = [DEPOT.join(',')]
        for (const link of links) {
          const url = new URL(link.href)
          assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/dir/')
          assert.ok(link.href.length <= 2048)
          const params = url.searchParams
          assert.equal(params.get('api'), '1')
          assert.equal(params.get('travelmode'), 'driving')
          assert.equal(params.get('origin'), visited.at(-1))
          const waypoints = params.get('waypoints')?.split('|') || []
          assert.ok(waypoints.length <= (mobile ? 3 : 9))
          visited.push(...waypoints, params.get('destination'))
        }
        assert.deepEqual(
          visited,
          [DEPOT, ...points].map((p) => p.join(',')),
        )
      }
  assert.deepEqual(mapsLinks(DEPOT, []), [])
  assert.throws(() => mapsLinks(DEPOT, [[91, 0]]))
})

test('test uploads read embedded GPS and trigger the intended facility rules', async () => {
  for (const [name, coords, kind] of [
    ['01-hospital-pothole.jpg', [9.9719, 76.28], 'hospital'],
    ['02-school-waste.jpg', [9.976, 76.2796], 'school'],
    ['03-street-drain.mp4', [9.977, 76.284], undefined],
    ['04-original-uk.jpg', [50.8261975, -0.10148944], undefined],
  ]) {
    const file = new File([await readFile('public/gps-samples/' + name)], name, {
      type: name.endsWith('mp4') ? 'video/mp4' : 'image/jpeg',
    })
    const actual = await mediaLocation(file)
    assert.ok(actual && distance(actual, coords) < 2, name)
    assert.equal(localCheck(actual)?.site?.kind, kind)
  }
})

test('QuickTime reads signed Apple coordinates from metadata, never video data', async () => {
  const box = (type, ...items) => {
    const contents = Buffer.concat(items)
    const header = Buffer.alloc(8)
    header.writeUInt32BE(contents.length + 8)
    if (typeof type === 'string') header.write(type, 4, 'latin1')
    else header.writeUInt32BE(type, 4)
    return Buffer.concat([header, contents])
  }
  const parse = (bytes) => movieLocation(new Uint8Array(bytes).buffer)
  const gps = Buffer.from('-10.12345+076.1234+25.5/')
  const tag = box('©xyz', Buffer.alloc(4), gps)
  assert.deepEqual(parse(box('moov', box('udta', tag))), [-10.12345, 76.1234])
  const keys = box(
    'keys',
    Buffer.alloc(8),
    box('mdta', Buffer.from('com.apple.quicktime.location.ISO6709')),
  )
  const list = box('ilst', box(1, box('data', Buffer.alloc(8), gps)))
  assert.deepEqual(parse(box('moov', box('meta', box('hdlr'), keys, list))), [-10.12345, 76.1234])
  assert.equal(parse(box('mdat', tag)), null)
  assert.equal(parse(box('moov', box('udta', tag)).subarray(0, 14)), null)
  assert.equal(isoLocation('+00.0-000.0/'), null)
  assert.equal(isoLocation('+92.1+050.5/'), null)
  assert.equal(await mediaLocation(new File(['invalid'], 'x.jpg', { type: 'image/jpeg' })), null)
})
