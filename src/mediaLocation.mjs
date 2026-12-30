import { isPoint } from '../shared.mjs'

// Camera coordinates, never an inferred location from the image itself.
// Keep these bytes in the browser and use only recognised location metadata.
const text = new TextDecoder('latin1')
const valid = (p) => (isPoint(p) && (p[0] !== 0 || p[1] !== 0) ? p : null)

export function isoLocation(value) {
  const match = value.match(/^([+-]\d{2}(?:\.\d+)?)([+-]\d{3}(?:\.\d+)?)(?:[+-]\d+(?:\.\d+)?)?\/?$/)
  return match ? valid([Number(match[1]), Number(match[2])]) : null
}

// Iterate MP4 / QuickTime boxes without interpreting video frames or comments as GPS.
export function movieLocation(buffer) {
  const data = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  const read = (a, b) => text.decode(bytes.subarray(a, b))
  let budget = 12000
  function* boxes(start, end) {
    while (start + 8 <= end && budget-- > 0) {
      let size = data.getUint32(start) || end - start
      const type = read(start + 4, start + 8)
      let body = start + 8
      if (size === 1) {
        if (body + 8 > end) return
        size = Number(data.getBigUint64(body))
        body += 8
      }
      if (start + size < body || start + size > end) return
      yield { type, id: data.getUint32(start + 4), body, end: start + size }
      start += size
    }
  }
  function metadata({ body, end }) {
    // QuickTime metadata omits the four-byte version field used in ISO MP4.
    const children = [...boxes(read(body + 4, body + 8) === 'hdlr' ? body : body + 4, end)]
    const keys = children.find((b) => b.type === 'keys')
    const list = children.find((b) => b.type === 'ilst')
    if (!list) return
    const key = keys
      ? [...boxes(keys.body + 8, keys.end)].findIndex(
          (b) =>
            b.type === 'mdta' &&
            b.end - b.body < 100 &&
            read(b.body, b.end) === 'com.apple.quicktime.location.ISO6709',
        ) + 1
      : 0
    for (const entry of boxes(list.body, list.end)) {
      if (entry.type !== '©xyz' && (!key || entry.id !== key)) continue
      for (const field of boxes(entry.body, entry.end)) {
        if (field.type === 'data' && field.end - field.body <= 160)
          return isoLocation(
            read(field.body + 8, field.end)
              .replace(/\0+$/, '')
              .trim(),
          )
      }
    }
  }
  const moov = [...boxes(0, buffer.byteLength)].find((b) => b.type === 'moov')
  if (!moov) return null
  const tags = [...boxes(moov.body, moov.end)]
  for (const tag of tags) {
    const { body, end, type } = tag
    if (type === 'udta' && body >= moov.body && end <= moov.end && tags.length < 12000)
      tags.push(...boxes(body, end))
    if (type === 'meta') {
      const point = metadata(tag)
      if (point) return point
    }
    if (type === '©xyz' && end - body >= 4 && end - body <= 160) {
      const point = isoLocation(
        read(body + 4, end)
          .replace(/\0+$/, '')
          .trim(),
      )
      if (point) return point
    }
    if (type === 'loci' && end - body >= 16) {
      // 3GPP location contains a name, role, then signed 16.16 longitude and latitude.
      let offset = body + 6
      while (offset < end && bytes[offset] !== 0) offset++
      offset += 2
      if (offset + 8 <= end) {
        const point = valid([data.getInt32(offset + 4) / 65536, data.getInt32(offset) / 65536])
        if (point) return point
      }
    }
  }
  return null
}

export async function mediaLocation(file) {
  try {
    if (!file || file.size > 40 * 1024 * 1024) return null
    const buffer = await file.arrayBuffer()
    if (file.type.startsWith('video/')) return movieLocation(buffer)
    const { default: exifr } = await import('exifr')
    const gps = await exifr.gps(new Uint8Array(buffer))
    return gps ? valid([gps.latitude, gps.longitude]) : null
  } catch {
    // An unreadable or stripped tag should never block an otherwise usable upload.
    return null
  }
}
