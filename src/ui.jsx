import React, { useEffect, useRef, useState } from 'react'
import {
  X,
  MapPin,
  ChevronUp,
  Clock3,
  TriangleAlert,
  Trash2,
  Lightbulb,
  Waves,
  Droplets,
  Ellipsis,
  LoaderCircle,
  ClipboardList,
  CircleCheckBig,
  UsersRound,
  HardHat,
  LocateFixed,
} from 'lucide-react'
import { categories, urgency, code } from '../shared.mjs'

export const icons = {
  Roads: TriangleAlert,
  Waste: Trash2,
  Lighting: Lightbulb,
  Drainage: Waves,
  Water: Droplets,
  Other: Ellipsis,
}
export const money = (n) => '₹' + Math.round(n).toLocaleString('en-IN')
export const coord = (p) => p.map((v) => v.toFixed(5)).join(', ')
export const lengthText = (m) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km')
export const when = (timestamp) =>
  new Date(timestamp).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
export const ago = (timestamp) => {
  const m = Math.floor((Date.now() - timestamp) / 60000)
  if (m < 1) return 'Just now'
  return m < 60
    ? m + 'm ago'
    : m < 1440
      ? Math.floor(m / 60) + 'h ago'
      : Math.floor(m / 1440) + 'd ago'
}
// sessionStorage survives a refresh. A duplicated tab may inherit a copy, so
// claim a lock for its lifetime and allocate a fresh selector on collision.
function tabSelector() {
  const make = () => crypto.randomUUID().replaceAll('-', '')
  let selector
  try {
    selector = sessionStorage.getItem('civic-tab')
  } catch {}
  if (!/^[a-f0-9]{32}$/.test(selector) || location.hash === '#signin') selector = make()
  function remember() {
    try {
      sessionStorage.setItem('civic-tab', selector)
    } catch {}
    return selector
  }
  if (!navigator.locks) return Promise.resolve(remember())
  return new Promise((resolve) => {
    const claim = () =>
      navigator.locks
        .request('civic-tab-' + selector, { ifAvailable: true }, (lock) => {
          if (!lock) {
            selector = make()
            return claim()
          }
          resolve(remember())
          return new Promise((release) =>
            window.addEventListener('pagehide', () => release(), { once: true }),
          )
        })
        .catch(() => resolve(remember()))
    claim()
  })
}
const currentTab = tabSelector()
// Share a refresh signal only. Every tab fetches its own authorised view.
export const changes =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('civic-changes') : null
export async function request(path, body) {
  const headers = { 'X-Civic-Tab': await currentTab }
  const options = { headers }
  if (body !== undefined) {
    options.method = 'POST'
    if (body instanceof FormData) options.body = body
    else {
      headers['Content-Type'] = 'application/json'
      options.body = JSON.stringify(body)
    }
  }
  return fetch('/api/' + path, options)
}
export async function api(path, body) {
  const res = await request(path, body)
  const data = await res.json()
  if (!res.ok)
    throw Object.assign(new Error(data.error || 'Something went wrong.'), {
      status: res.status,
      data,
    })
  if (body !== undefined && /^(reports($|\/)|accounts\/|rates$|signup$)/.test(path))
    changes?.postMessage('refresh')
  return data
}
export function locate() {
  return new Promise((resolve, reject) => {
    const denied = () => reject(new Error('Location unavailable. Select a point on the map.'))
    if (!navigator.geolocation) return denied()
    navigator.geolocation.getCurrentPosition(
      (p) => resolve([p.coords.latitude, p.coords.longitude]),
      denied,
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 },
    )
  })
}
export function useTask() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function run(work) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run, setError }
}
export function Brand({ onClick }) {
  return (
    <button className="brand" onClick={onClick} aria-label="CivicLens home">
      <img src="/lens.svg" alt="" />
      <span>
        Civic<b>Lens</b>
      </span>
    </button>
  )
}
export function Modal({ title, sub, onClose, children, wide = false, icon: Icon }) {
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      d.close()
      document.body.style.overflow = prev
    }
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      aria-label={title}
    >
      <div className="modal-inner">
        <header className="modal-head">
          <div>
            {sub && <div className="eyebrow">{sub}</div>}
            <h2>
              {Icon && <Icon />}
              {title}
            </h2>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="icon-btn">
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Busy() {
  return <LoaderCircle className="spin" size={17} />
}
export function ErrorLine({ error }) {
  return error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : null
}
export function Status({ value }) {
  return (
    <span className={'status ' + value.toLowerCase().replace(' ', '-')}>
      <i />
      {value}
    </span>
  )
}
export function Photo({ report, photo = report.photo }) {
  const index = ['Roads', 'Waste', 'Lighting', 'Drainage'].indexOf(report.category)
  const Icon = icons[report.category]
  return photo ? (
    <img alt={report.title} src={'/api/photos/' + photo} className="photo" />
  ) : report.sample && index !== -1 ? (
    <span
      role="img"
      aria-label={report.category + ' sample'}
      className={'photo sample sample' + index}
    />
  ) : (
    <span className="photo placeholder" style={{ color: categories[report.category].color }}>
      <Icon />
    </span>
  )
}
export function Stats({ reports }) {
  const items = [
    [ClipboardList, 'Issues reported', reports.length, 'mint'],
    [
      HardHat,
      'In progress',
      reports.filter((r) => ['In progress', 'In review'].includes(r.status)).length,
      'amber',
    ],
    [
      CircleCheckBig,
      'Issues resolved',
      reports.filter((r) => r.status === 'Resolved').length,
      'blue',
    ],
    [UsersRound, 'Community votes', reports.reduce((sum, r) => sum + r.votes, 0), 'lilac'],
  ]
  return (
    <div className="stats">
      {items.map(([Icon, label, n, color]) => (
        <div key={label} className="stat">
          <span className={'stat-icon ' + color}>
            <Icon />
          </span>
          <div>
            <strong>{n.toLocaleString('en-IN')}</strong>
            <small>{label}</small>
          </div>
        </div>
      ))}
    </div>
  )
}
export function ReportRow({
  report: r,
  open,
  select,
  selected,
  staff = false,
  locateReport,
  highlighted,
}) {
  return (
    <div className={'report-row ' + (selected || highlighted ? 'selected' : '')}>
      {select && (
        <input
          type="checkbox"
          aria-label={'Select ' + r.title}
          checked={!!selected}
          onChange={() => select(r.id)}
        />
      )}
      <button className="row-content" onClick={() => open(r.id)}>
        <Photo report={r} />
        <span className="row-text">
          {locateReport && (
            <small className="row-code">
              {code(r.id)} · {ago(r.created)} · {r.votes} votes
            </small>
          )}
          <strong>{r.title}</strong>
          <span className="place">
            <MapPin />
            {r.place}
          </span>
          <span className="row-meta">
            <Status value={r.status} />
            {staff ? (
              <span className={'priority ' + urgency(r).label}>
                {urgency(r).label + ' · ' + urgency(r).score}
              </span>
            ) : (
              <span className="age">
                <Clock3 />
                {ago(r.created)}
              </span>
            )}
          </span>
        </span>
        {!select && !locateReport && (
          <span className={'votes ' + (r.voted ? 'voted' : '')}>
            <ChevronUp />
            {r.votes}
          </span>
        )}
      </button>
      {locateReport && (
        <button
          className="find-pin"
          title={'Show ' + code(r.id) + ' on map'}
          onClick={() => locateReport(r)}
        >
          <LocateFixed size={17} />
        </button>
      )}
    </div>
  )
}
export function Empty({ children }) {
  return (
    <div className="empty">
      <MapPin />
      <p>{children || 'No reports match these filters.'}</p>
    </div>
  )
}
