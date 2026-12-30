import { isPoint } from '../shared.mjs'

// Each section's destination is the next origin. This keeps the boundary
// stop on both maps without asking crews to visit it twice.
export function mapsLinks(start, destinations, mobile = false) {
  if (!isPoint(start) || !destinations.every(isPoint))
    throw new RangeError('Invalid route location')
  const links = []
  const limit = mobile ? 4 : 10
  let origin = start
  for (let i = 0; i < destinations.length; i += limit) {
    const section = destinations.slice(i, i + limit)
    const destination = section.at(-1)
    const url = new URL('https://www.google.com/maps/dir/')
    url.searchParams.set('api', '1')
    url.searchParams.set('origin', origin.join(','))
    url.searchParams.set('destination', destination.join(','))
    url.searchParams.set('travelmode', 'driving')
    if (section.length > 1)
      url.searchParams.set(
        'waypoints',
        section
          .slice(0, -1)
          .map((p) => p.join(','))
          .join('|'),
      )
    links.push({ href: url.href, first: i + 1, last: i + section.length })
    origin = destination
  }
  return links
}
