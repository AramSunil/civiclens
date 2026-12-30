import React, { useState } from 'react'
import {
  ArrowRight,
  Plus,
  Map,
  MapPin,
  ChevronDown,
  LocateFixed,
  SlidersHorizontal,
  Maximize2,
  Minimize2,
  Camera,
  ClipboardCheck,
  ShieldCheck,
  ChevronRight,
  Check,
} from 'lucide-react'
import { Brand, Stats, ReportRow, Empty, icons, locate } from './ui'
import { CENTER, categories, statuses } from '../shared.mjs'
import CityMap from './CityMap'

export function Filters({
  category,
  setCategory,
  status,
  setStatus,
  municipality = false,
  repairs = false,
}) {
  return (
    <div className="filter-row">
      <select
        value={category}
        aria-label="Filter category"
        onChange={(e) => setCategory(e.target.value)}
      >
        <option value="">All categories</option>
        {Object.keys(categories).map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
      {setStatus && (
        <select
          value={status}
          aria-label="Filter status"
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          {municipality && <option value="active">Active jobs</option>}
          {(repairs ? statuses.slice(2) : statuses).map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      )}
    </div>
  )
}
export function Legend() {
  return (
    <div className="legend">
      {Object.entries(categories).map(([key, c]) => (
        <span key={key}>
          <i style={{ background: c.color }} />
          {key}
        </span>
      ))}
    </div>
  )
}
function ArtPin({ type }) {
  const Icon = icons[type]
  return (
    <span className={'art-pin ' + type}>
      <span className="pin">
        <span>
          <Icon strokeWidth={2.2} />
        </span>
      </span>
    </span>
  )
}

export default function Home({ data: { reports, user }, open, auth, report, go, notify }) {
  const [category, setCategory] = useState(''),
    [status, setStatus] = useState(''),
    [full, setFull] = useState(false)
  const [focus, setFocus] = useState(),
    [near, setNear] = useState(false),
    [picker, setPicker] = useState(false)
  const filtered = reports.filter(
    (r) => (!category || r.category === category) && (!status || r.status === status),
  )
  const isStaff = user && user.role !== 'resident'
  async function place(useCurrent) {
    setPicker(false)
    try {
      const coords = useCurrent ? await locate() : CENTER
      setNear(useCurrent)
      setFocus({ coords, zoom: 14 })
      go('map')
    } catch (e) {
      notify(e.message)
    }
  }
  return (
    <main>
      <section className="hero">
        <div className="art" aria-hidden="true">
          <img src="/kochi.webp" alt="" fetchPriority="high" />
          <ArtPin type="Roads" />
          <ArtPin type="Waste" />
          <ArtPin type="Lighting" />
        </div>
        <div className="wrap hero-front">
          <div className="location">
            <button
              className="location-pill"
              onClick={() => setPicker(!picker)}
              aria-expanded={picker}
            >
              <MapPin />
              {near ? 'My location' : 'Kochi, Kerala'}
              <ChevronDown />
            </button>
            {picker && (
              <div className="popover">
                <button onClick={() => place(false)}>
                  <MapPin />
                  Kochi, Kerala{!near && <Check />}
                </button>
                <button onClick={() => place(true)}>
                  <LocateFixed />
                  Use my location
                </button>
              </div>
            )}
          </div>
          <h1>
            Spot an issue.
            <br />
            <em>Make a difference.</em>
          </h1>
          <p>
            Report local issues, track repairs, and work with your municipality to build a better
            neighbourhood.
          </p>
          <div className="actions">
            <button className="btn primary" onClick={() => (isStaff ? go('portal') : report())}>
              {isStaff ? (
                <>
                  <ArrowRight />
                  My dashboard
                </>
              ) : (
                <>
                  <Plus />
                  Report an issue
                </>
              )}
            </button>
            <button className="btn secondary" onClick={() => go('map')}>
              <Map />
              Explore map
            </button>
          </div>
        </div>
      </section>
      <div className="wrap">
        <Stats reports={reports} />
        <section id="map" className={'community ' + (full ? 'expanded' : '')}>
          <div className="section-head">
            <div className="title-row">
              <h2>Community map</h2>
              <span className="live">
                <i />
                Live
              </span>
            </div>
            <div className="tools">
              <SlidersHorizontal size={18} />
              <Filters {...{ category, setCategory, status, setStatus }} />
              <button
                className="btn square secondary"
                aria-label={full ? 'Exit full screen' : 'Expand map'}
                onClick={() => setFull(!full)}
              >
                {full ? <Minimize2 /> : <Maximize2 />}
              </button>
            </div>
          </div>
          <div className="board panel">
            <div className="map-column">
              <CityMap
                publicMap={!full}
                reports={filtered}
                focus={focus}
                open={open}
                choose={isStaff ? null : report}
              />
              <Legend />
            </div>
            <div className="feed">
              <div className="feed-head">
                <h3>Recent reports</h3>
                <span>{filtered.length}</span>
              </div>
              <div className="scroll-list">
                {filtered.map((r) => (
                  <ReportRow key={r.id} report={r} open={open} />
                ))}
                {!filtered.length && <Empty />}
              </div>
            </div>
          </div>
          <div className="map-caption">
            <span>
              {!isStaff
                ? 'Select a point on the map to report an issue.'
                : 'Select a pin to see report details.'}{' '}
              {reports.some((r) => r.sample === 1) && 'Includes sample reports.'}
            </span>
            <button className="text" onClick={() => (isStaff ? go('portal') : report())}>
              {isStaff ? 'My dashboard' : 'Report an issue'}
              <ArrowRight size={16} />
            </button>
          </div>
        </section>
      </div>
      <section id="how">
        <div className="wrap">
          <h2>How it works</h2>
          <div className="steps">
            {[
              [
                Camera,
                'Report the issue',
                'Add a photo or video and check the pin. CivicLens suggests a category and gives nearby schools and hospitals priority.',
              ],
              [
                ClipboardCheck,
                'Track the repair',
                'The report goes to the responsible department. Follow its progress as a crew plans the visit and completes the work.',
              ],
              [
                ShieldCheck,
                'See the result',
                'A municipal crew submits a repair photo. An administrator checks the evidence before closing the report.',
              ],
            ].map(([Icon, title, body]) => (
              <div key={title}>
                <Icon />
                <h3>{title}</h3>
                <p>{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <footer className="wrap">
        <Brand onClick={() => go()} />
        <div>
          {user ? (
            <button onClick={() => go('portal')}>
              My dashboard <ChevronRight />
            </button>
          ) : (
            ['Resident', 'Municipality', 'Admin'].map((s) => (
              <button key={s} onClick={() => auth('signin', s.toLowerCase())}>
                {s} portal <ChevronRight />
              </button>
            ))
          )}
        </div>
      </footer>
    </main>
  )
}
