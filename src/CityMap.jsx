import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Crosshair, Plus, Minus, MapPin, Maximize, LocateFixed, Flag } from 'lucide-react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import { categories, CENTER, point, code } from '../shared.mjs'
import { icons, locate } from './ui'

function Pin({ map, coords, color, title, children, click, special, highlight }) {
  const [el] = useState(() => document.createElement('span'))
  const handler = useRef(click)
  handler.current = click
  const [lat, lng] = coords
  useEffect(() => {
    const icon = L.divIcon({
      html: el,
      iconSize: [36, 43],
      iconAnchor: [18, 42],
      className: 'civic-marker',
    })
    const marker = L.marker([lat, lng], {
      icon,
      title,
      alt: title,
      zIndexOffset: highlight ? 1600 : special ? 800 : 0,
      keyboard: !!handler.current,
    })
    marker.on('click', () => handler.current?.())
    marker.on('add', () => marker.getElement()?.setAttribute('aria-label', title))
    map.addLayer(marker)
    return () => map.removeLayer(marker)
  }, [map, lat, lng, title, special, el, highlight])
  return createPortal(
    <span
      className={'pin ' + (special ? 'special' : '') + (highlight ? ' highlighted' : '')}
      style={{ '--pin': color }}
    >
      <span>{children}</span>
    </span>,
    el,
  )
}
export default function CityMap({
  reports = [],
  focus,
  choose,
  selected = [],
  open,
  spot,
  route,
  origin,
  heat = false,
  onLocated,
  small = false,
  publicMap = false,
  fitReports = false,
  latestId,
}) {
  const node = useRef(),
    [map, setMap] = useState(),
    [message, setMessage] = useState('')
  const actions = useRef()
  const clusters = useRef()
  actions.current = { choose, onLocated }
  useEffect(() => {
    const m = L.map(node.current, {
      zoomControl: false,
      scrollWheelZoom: !publicMap,
      attributionControl: false,
      maxZoom: 19,
      minZoom: 2,
    }).setView(focus?.coords || CENTER, focus?.zoom || 14)
    L.control.attribution({ prefix: false }).addTo(m)
    if (fitReports) {
      clusters.current = L.markerClusterGroup({
        maxClusterRadius: 37,
        showCoverageOnHover: false,
        spiderfyDistanceMultiplier: 1.45,
        animate: false,
        iconCreateFunction: (group) =>
          L.divIcon({
            className: 'group-pin',
            iconSize: [38, 38],
            html:
              '<span aria-label="' +
              group.getChildCount() +
              ' nearby reports">' +
              group.getChildCount() +
              '</span>',
          }),
      }).addTo(m)
    }
    let triedWiderView = false
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
    })
      .addTo(m)
      .on('tileerror', ({ coords }) => {
        if (coords.z !== m.getZoom()) return
        if (small && coords.z > 14 && !triedWiderView) {
          triedWiderView = true
          m.setView(m.getCenter(), Math.max(14, coords.z - 2), { animate: false })
        } else setMessage('Map tiles unavailable. Check your connection.')
      })
      .on('tileload', () => setMessage((old) => (old.startsWith('Map tiles') ? '' : old)))
    m.on('click', (e) => actions.current.choose?.([e.latlng.lat, e.latlng.wrap().lng]))
    const observer = new ResizeObserver(() => m.invalidateSize())
    observer.observe(node.current)
    setMap(m)
    return () => {
      observer.disconnect()
      m.remove()
    }
  }, [])
  // Do not disturb a crew's zoom on a routine background poll or while driving.
  const locationSet =
    fitReports && !route
      ? reports
          .map((r) => r.id)
          .sort((a, b) => a - b)
          .join(',')
      : ''
  useEffect(() => {
    if (map && locationSet) fit()
  }, [map, locationSet])
  const selectedIds = selected.join(',')
  useEffect(() => {
    if (!map || route || !selectedIds) return
    const pins = reports.filter((r) => selected.includes(r.id)).map(point)
    const view = map.getBounds().pad(-0.09)
    if (pins.some((p) => !view.contains(p))) {
      map.fitBounds(pins, { padding: [65, 60], maxZoom: 16, animate: false })
    }
  }, [map, selectedIds, route])
  useEffect(() => {
    if (map && focus) map.setView(focus.coords, focus.zoom || 16, { animate: false })
  }, [map, focus])
  useEffect(() => {
    if (!map) return
    const layers = L.layerGroup().addTo(map)
    if (heat)
      reports.forEach((r) => {
        L.circle(point(r), {
          radius: 370,
          color: '#f57c27',
          stroke: false,
          fillOpacity: 0.17,
          interactive: false,
        }).addTo(layers)
        L.circle(point(r), {
          radius: 155,
          color: '#ed4e42',
          stroke: false,
          fillOpacity: 0.27,
          interactive: false,
        }).addTo(layers)
      })
    return () => layers.remove()
  }, [map, heat, reports])
  useEffect(() => {
    if (!map || !route) return
    const lines = L.layerGroup().addTo(map)
    const dashed = route.mode === 'direct' ? '7 9' : null
    L.polyline(route.geometry, { color: 'white', weight: 9, dashArray: dashed }).addTo(lines)
    const path = L.polyline(route.geometry, {
      color: '#1469df',
      weight: 5,
      dashArray: dashed,
    }).addTo(lines)
    map.fitBounds(path.getBounds().extend(L.latLngBounds(reports.map(point))), {
      padding: [55, 60],
      maxZoom: 17,
    })
    return () => lines.remove()
  }, [map, route])
  function fit() {
    const points = [...reports.map(point), ...[spot, origin].filter(Boolean)]
    if (points.length)
      map.fitBounds(points, {
        paddingTopLeft: [68, 60],
        paddingBottomRight: [40, 40],
        maxZoom: 16,
        animate: false,
      })
    else map.setView(CENTER, 14)
  }
  async function here() {
    setMessage('Locating…')
    try {
      const p = await locate()
      setMessage('')
      map.setView(p, 16)
      actions.current.onLocated?.(p)
    } catch (e) {
      setMessage(e.message)
      setTimeout(() => setMessage(''), 5000)
    }
  }
  return (
    <div className={'map-wrap ' + (small ? 'small-map' : '') + (choose ? ' choose' : '')}>
      <div ref={node} className="leaf" aria-label="Street map" />
      {map && (
        <>
          {reports.map((r) => {
            const Icon = icons[r.category],
              idx = (route?.ids || selected).indexOf(r.id)
            const highlight = fitReports && !route && (focus?.id ?? latestId) === r.id
            return (
              <Pin
                key={r.id}
                map={(!route && !highlight && idx === -1 && clusters.current) || map}
                coords={point(r)}
                title={fitReports ? code(r.id) + ' · ' + r.title + ' · ' + r.status : r.title}
                highlight={highlight}
                click={() => open?.(r.id)}
                color={idx !== -1 ? '#1469df' : categories[r.category].color}
                special={idx !== -1}
              >
                {idx !== -1 ? idx + 1 : <Icon size={17} />}
              </Pin>
            )
          })}
          {spot && (
            <Pin map={map} coords={spot} color="#092e41" title="Report location" special>
              <MapPin size={18} />
            </Pin>
          )}
          {origin && (
            <Pin map={map} coords={origin} color="#152c42" title="Route start" special>
              <Flag size={16} />
            </Pin>
          )}
          <div className="map-tools">
            <div>
              <button title="Zoom in" type="button" onClick={() => map.zoomIn()}>
                <Plus />
              </button>
              <button title="Zoom out" type="button" onClick={() => map.zoomOut()}>
                <Minus />
              </button>
            </div>
            <div>
              <button type="button" title="Use my location" onClick={here}>
                <LocateFixed />
              </button>
              {!small && (
                <button title="Fit all locations" type="button" onClick={fit}>
                  <Maximize />
                </button>
              )}
            </div>
          </div>
          {message && (
            <div className="map-msg">
              <Crosshair size={14} />
              {message}
            </div>
          )}
        </>
      )}
    </div>
  )
}
