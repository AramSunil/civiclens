import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Flag,
  LocateFixed,
  Navigation,
  Plus,
  Route,
  Search,
  Undo2,
  UsersRound,
  X,
  Layers,
  Download,
  CornerDownLeft,
  MapPin,
} from 'lucide-react'
import { categories, code, point, DEPOT, urgency, cost, inQueue, distance } from '../shared.mjs'
import {
  Stats,
  Empty,
  ReportRow,
  api,
  useTask,
  ErrorLine,
  Busy,
  locate,
  coord,
  money,
  lengthText,
} from './ui'
import CityMap from './CityMap'
import { Filters, Legend } from './Home'
import { Access, Rates } from './Admin'
import { mapsLinks } from './directions.mjs'

export default function Workspace(props) {
  const routeDraft = useRef({})
  const {
    data: { user, reports, accounts },
    go,
    page,
    report,
  } = props
  const isAdmin = user.role === 'admin',
    resident = user.role === 'resident'
  const titles = resident
    ? { portal: 'Community map', mine: 'My reports' }
    : isAdmin
      ? {
          portal: 'City overview',
          access: 'Municipality access',
          rates: 'Repair rates',
          review: 'Verify repairs',
        }
      : { portal: 'Work queue', route: 'Route planner', review: 'Submitted repairs' }
  const view = Object.hasOwn(titles, page) ? page : 'portal'
  const count = accounts?.filter((a) => a.access === 'pending').length
  return (
    <main className="dashboard">
      <div className="wrap">
        <div className="section-head">
          <div>
            <div className="eyebrow">{user.role} portal</div>
            <h1>{titles[view]}</h1>
          </div>
          {resident ? (
            <button className="btn primary" onClick={() => report()}>
              <Plus />
              Report an issue
            </button>
          ) : isAdmin ? (
            view === 'portal' && (
              <button className="btn primary" onClick={() => go('access')}>
                <UsersRound />
                {count ? count + ' pending request' + (count > 1 ? 's' : '') : 'Manage access'}
              </button>
            )
          ) : (
            view !== 'route' && (
              <button className="btn primary" onClick={() => go('route')}>
                <Route />
                Plan a route
              </button>
            )
          )}
        </div>
        {view === 'access' ? (
          <Access {...props} />
        ) : view === 'rates' ? (
          <Rates {...props} />
        ) : view === 'route' ? (
          <Planner {...props} draft={routeDraft} />
        ) : (
          <>
            {isAdmin && view === 'portal' && <Stats reports={reports} />}
            <Explorer key={view} {...props} view={view} />
          </>
        )}
      </div>
    </main>
  )
}

function Explorer({ view, data: { reports, user }, open, report, go }) {
  const resident = user.role === 'resident',
    admin = user.role === 'admin',
    review = view === 'review',
    municipality = user.role === 'municipality',
    workMap = municipality && !review
  const [newest, setNewest] = useState(false)
  const mapColumn = useRef(),
    feed = useRef()
  const [category, setCategory] = useState(''),
    [status, setStatus] = useState(''),
    [search, setSearch] = useState('')
  const [heat, setHeat] = useState(admin && !review),
    [area, setArea] = useState(),
    [focus, setFocus] = useState()
  const [mine, setMine] = useState('mine')
  useEffect(() => {
    if (!resident || view !== 'portal' || !navigator.permissions) return
    let active = true
    navigator.permissions
      .query({ name: 'geolocation' })
      .then(async (permission) => {
        if (permission.state === 'granted') {
          const coords = await locate()
          if (active) setFocus((previous) => previous || { coords, zoom: 15 })
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [resident, view])
  const pool = useMemo(
    () =>
      reports.filter((r) =>
        review
          ? admin
            ? r.status === 'In review'
            : !inQueue(r)
          : view === 'mine'
            ? !!r[mine]
            : true,
      ),
    [reports, mine, view, admin, resident, review],
  )
  const filtered = pool
    .filter((r) => {
      const q = search.toLowerCase().trim()
      const terms = q
        .replace(/\b(show|me|all|the|near|in|at|reports?|issues?|from|with|priority|on|of)\b/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
      const haystack = [
        r.title,
        r.description,
        r.place,
        r.site?.name,
        r.site?.kind,
        code(r.id),
        r.category,
        categories[r.category].department,
        r.status,
        urgency(r).label,
        inQueue(r) ? 'open' : '',
      ]
        .join(' ')
        .toLowerCase()
      return (
        (!category || r.category === category) &&
        (!status || (status === 'active' ? inQueue(r) : r.status === status)) &&
        (!area || distance(area, point(r)) <= 750) &&
        terms.every((t) => haystack.includes(t.replace(/s$/, '')))
      )
    })
    .sort((a, b) => {
      if (resident || newest) return b.created - a.created || b.id - a.id
      if (workMap && inQueue(a) !== inQueue(b)) return inQueue(b) ? 1 : -1
      return urgency(b).score - urgency(a).score || b.created - a.created
    })
  const latest = workMap ? pool[0] : null
  useEffect(() => {
    if (latest) setFocus(undefined)
  }, [latest?.id])
  function locateReport(r) {
    setFocus({ coords: point(r), zoom: 16, id: r.id })
    if (window.innerWidth <= 760) mapColumn.current?.scrollIntoView({ behavior: 'smooth' })
  }
  function jumpLatest() {
    setSearch('')
    setCategory('')
    setStatus('')
    setNewest(true)
    locateReport(latest)
    feed.current?.scrollTo(0, 0)
  }
  const mapFocus = useMemo(
    () => (view === 'mine' && pool.length ? { coords: point(pool[0]), zoom: 14 } : undefined),
    [view, pool[0]?.id],
  )
  function pickArea(p) {
    setArea(p)
    setFocus({ coords: p, zoom: 15 })
  }
  function searchOnMap(e) {
    e.preventDefault()
    if (filtered[0]) locateReport(filtered[0])
  }
  function download() {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            type: 'FeatureCollection',
            features: filtered.map((r) => ({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [r.lng, r.lat] },
              properties: {
                id: code(r.id),
                title: r.title,
                status: r.status,
                category: r.category,
                department: categories[r.category].department,
                priority: urgency(r).score,
                nearbyFacility: r.site?.name || r.site?.kind || null,
                distanceMetres: r.site?.metres ?? null,
                estimate: cost(r),
                votes: r.votes,
              },
            })),
          },
          null,
          2,
        ),
      ],
      { type: 'application/geo+json' },
    )
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'civiclens-reports.geojson'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <>
      {view === 'mine' && (
        <div className="segmented">
          <button className={mine === 'mine' ? 'active' : ''} onClick={() => setMine('mine')}>
            Submitted by me
          </button>
          <button className={mine === 'voted' ? 'active' : ''} onClick={() => setMine('voted')}>
            Upvoted
          </button>
        </div>
      )}
      <div className="workspace-tools">
        <form className="search" onSubmit={searchOnMap}>
          <Search />
          <input
            type="search"
            aria-label="Search reports"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              resident
                ? 'Search by issue, street or ID'
                : 'Try “high priority roads” or a street name'
            }
          />
          <button title="Locate first result">
            <CornerDownLeft />
          </button>
        </form>
        <Filters
          municipality={workMap}
          repairs={review}
          {...{ category, setCategory, status, setStatus: review && admin ? null : setStatus }}
        />
        {admin && (
          <>
            <button
              className={'btn ' + (heat ? 'primary' : 'secondary')}
              onClick={() => setHeat(!heat)}
            >
              <Layers />
              Hotspots
            </button>
            <button
              title="Export filtered GeoJSON"
              className="btn secondary square"
              onClick={download}
            >
              <Download />
            </button>
          </>
        )}
      </div>
      <div className={'workspace-note' + (workMap ? ' queue-info' : '')}>
        {resident ? (
          'Tap the map to report an issue. Open a pin to see progress or upvote.'
        ) : admin ? (
          area ? (
            <button className="text" onClick={() => setArea(null)}>
              Within 750 m of {coord(area)} <X size={16} />
            </button>
          ) : (
            'Tap the map to inspect reports within 750 m. Select a pin for details.'
          )
        ) : review ? (
          'Repairs awaiting verification and completed work.'
        ) : (
          <>
            <span>
              All stages appear on the map. Plan routes for reported and in-progress jobs.
            </span>
            {latest && (
              <button className="text" onClick={jumpLatest} aria-live="polite">
                <MapPin size={16} />
                Show latest · {code(latest.id)}
              </button>
            )}
          </>
        )}
      </div>
      <div className="board panel">
        <div className="map-column" ref={mapColumn}>
          <CityMap
            reports={filtered}
            fitReports={municipality}
            latestId={!latest?.sample ? latest?.id : undefined}
            open={open}
            choose={resident ? report : admin ? pickArea : null}
            heat={heat}
            spot={area}
            focus={focus || mapFocus}
          />
          <Legend />
        </div>
        <div className="feed">
          <div className="feed-head">
            <h3>{review ? 'Repairs' : resident || workMap ? 'Reports' : 'By priority'}</h3>
            <span>{filtered.length}</span>
            {workMap && (
              <select
                className="queue-sort"
                value={newest ? 'new' : 'priority'}
                aria-label="Sort reports"
                onChange={(e) => {
                  setNewest(e.target.value === 'new')
                  feed.current?.scrollTo(0, 0)
                }}
              >
                <option value="priority">By priority</option>
                <option value="new">Newest first</option>
              </select>
            )}
          </div>
          <div className="scroll-list" ref={feed}>
            {filtered.map((r) => (
              <ReportRow
                staff={!resident}
                key={r.id}
                report={r}
                open={open}
                locateReport={municipality ? locateReport : null}
                highlighted={municipality && focus?.id === r.id}
              />
            ))}
            {!filtered.length && (
              <Empty>
                {view === 'mine' && !pool.length
                  ? 'No reports here yet. Open the community map to get started.'
                  : null}
              </Empty>
            )}
          </div>
        </div>
      </div>
      {admin && (
        <div className="map-caption">
          <span>
            {filtered.length} matching reports · Estimated work value{' '}
            {money(filtered.reduce((sum, r) => sum + cost(r), 0))}
          </span>
          <button className="text" onClick={() => go('rates')}>
            Edit rates <ArrowRight size={15} />
          </button>
        </div>
      )}
    </>
  )
}

function GoogleRoute({ start, stops, planned }) {
  const mobile =
    navigator.userAgentData?.mobile ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))
  const links = mapsLinks(start, stops.map(point), mobile)
  const style = 'btn maps-link ' + (planned ? 'primary' : 'secondary')
  if (!links.length) return null
  return links.length === 1 ? (
    <a className={style} target="_blank" rel="noopener noreferrer" href={links[0].href}>
      <Navigation /> {planned ? 'Open in Google Maps' : 'Google Maps · selection order'}
    </a>
  ) : (
    <div className="maps-parts">
      <small>
        Google Maps · {planned ? 'planned' : 'selection'} order. Open each part in sequence to
        include every stop.
      </small>
      <div>
        {links.map(({ href, first, last }, i) => (
          <a
            key={first}
            className={style}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            title={'Google Maps · stops ' + first + '–' + last}
          >
            <Navigation />
            Part {i + 1}
          </a>
        ))}
      </div>
    </div>
  )
}

function Planner({ data: { reports }, open, notify, draft }) {
  const queue = reports.filter(inQueue)
  const cache = draft.current
  const [ids, setIds] = useState(cache.ids || []),
    [start, setStart] = useState(cache.start || DEPOT),
    [source, setSource] = useState(cache.source || 'Kochi depot'),
    [round, setRound] = useState(cache.round || false)
  const [focus, setFocus] = useState(cache.focus),
    [route, setRoute] = useState(cache.route),
    [category, setCategory] = useState(cache.category || '')
  const board = useRef()
  useEffect(() => {
    draft.current = { ids, start, source, round, focus, route, category }
  }, [ids, start, source, round, focus, route, category, draft])
  const { busy, error, run, setError } = useTask()
  const selected = ids.map((id) => queue.find((r) => r.id === id)).filter(Boolean)
  const otherIssues = selected[0]?.videoGroup
    ? queue.filter((r) => r.videoGroup === selected[0].videoGroup && !ids.includes(r.id))
    : []
  useEffect(() => {
    if (selected.length !== ids.length || (route && route.ids.some((id) => !ids.includes(id)))) {
      setIds(selected.map((r) => r.id))
      setRoute(null)
      setError('A stop left the work queue. Check your selection.')
    }
  }, [reports, route])
  function update(id) {
    if (busy) return
    if (ids.length >= 12 && !ids.includes(id)) return notify('Choose up to 12 stops per route.')
    setRoute(null)
    setError('')
    if (focus?.id === id) setFocus(null)
    setIds(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id])
  }
  function nearby() {
    const anchor = selected.length ? point(selected[0]) : start
    const group = queue
      .filter((r) => (!category || r.category === category) && !ids.includes(r.id))
      .map((r) => ({ id: r.id, d: distance(anchor, point(r)) }))
      .filter((r) => r.d <= 1000)
      .sort((a, b) => a.d - b.d)
      .slice(0, 12 - ids.length)
    if (!group.length)
      return setError(
        'No additional stops within 1 km. Select a different starting report or category.',
      )
    setError('')
    setIds([...ids, ...group.map((r) => r.id)])
  }
  function origin(p, label = 'Map pin') {
    if (busy) return
    setSource(label)
    setStart(p)
    setFocus({ coords: p, zoom: 14 })
    setRoute(null)
    setError('')
  }
  async function here() {
    try {
      origin(await locate(), 'My location')
    } catch (e) {
      setError(e.message)
    }
  }
  const optimize = () =>
    run(async () => {
      setRoute(await api('route', { ids, start, roundTrip: round }))
      if (window.innerWidth <= 760) board.current?.scrollIntoView({ behavior: 'smooth' })
    })
  const listed = queue.filter((r) => !category || category === r.category || ids.includes(r.id))
  const ordered = route ? route.ids.map((id) => queue.find((r) => r.id === id)).filter(Boolean) : []
  const destinations = route ? ordered : selected
  const saved = route?.mode === 'driving' ? route.savedSeconds : route?.savedMetres
  const reduction =
    route?.mode === 'driving'
      ? saved < 60
        ? Math.round(saved) + ' sec'
        : Math.round(saved / 60) + ' min'
      : lengthText(saved ?? 0)
  const stops =
    round && destinations.length
      ? [...destinations, { title: 'Return to ' + source, lat: start[0], lng: start[1] }]
      : destinations
  return (
    <>
      <div className="planner-config">
        <div>
          <Flag />
          <div>
            <strong>{source}</strong>
            <small>{coord(start)}</small>
          </div>
        </div>
        <button disabled={busy} className="btn secondary compact" onClick={here}>
          <LocateFixed />
          My location
        </button>
        <button disabled={busy} className="text" onClick={() => origin(DEPOT, 'Kochi depot')}>
          Reset to depot
        </button>
        <label className="check">
          <input
            type="checkbox"
            checked={round}
            disabled={busy}
            onChange={(e) => {
              setRound(e.target.checked)
              setRoute(null)
            }}
          />
          Return to start
        </label>
      </div>
      <div className="workspace-note">
        Tap an empty map point to set the start. Select up to 12 active reports using pins or
        checkboxes.
      </div>
      <div className="board panel planner" ref={board}>
        <div className="map-column">
          <CityMap
            reports={route ? ordered : listed}
            fitReports
            open={route ? open : update}
            selected={ids}
            origin={start}
            choose={(p) => origin(p)}
            focus={focus}
            route={route}
          />
          <Legend />
        </div>
        <div className="feed">
          {route ? (
            <>
              <div className="route-head">
                <div className="between">
                  <h3>
                    {route.mode === 'direct' ? 'Straight-line estimate' : 'Fastest stop order'}
                  </h3>
                  <button className="text" onClick={() => setRoute(null)}>
                    Edit stops
                  </button>
                </div>
                <strong>
                  {lengthText(route.metres)}{' '}
                  {route.mode === 'driving' && ' · ' + Math.ceil(route.seconds / 60) + ' min'}
                </strong>
                <small>
                  {route.mode === 'direct'
                    ? 'Road routing unavailable. Dashed lines do not follow roads.'
                    : 'By car, excluding traffic and repair time.'}
                </small>
                {ordered.length > 1 && saved != null && (
                  <div className="route-benefit">
                    {saved >= 0.5
                      ? route.mode === 'driving'
                        ? 'About ' + reduction + ' faster than selection order'
                        : reduction + ' shorter in straight lines than selection order'
                      : 'Your selection already matched the best estimate.'}
                  </div>
                )}
                {route.mode === 'direct' && (
                  <button className="text" disabled={busy} onClick={optimize}>
                    {busy ? <Busy /> : 'Retry road routing'}
                  </button>
                )}
              </div>
              <div className="scroll-list">
                <div className="origin">
                  <Flag size={16} /> {source}
                </div>
                {stops.map((r, i) => {
                  const leg = route.legs[i]
                  const prev = i ? point(stops[i - 1]) : start
                  return (
                    <div key={r.id ?? 'return'} className="stop">
                      <b>{i + 1}</b>
                      <button
                        onClick={() => (r.id ? open(r.id) : setFocus({ coords: start, zoom: 16 }))}
                      >
                        <strong>{r.title}</strong>
                        <small>
                          {leg && lengthText(leg.metres)}{' '}
                          {leg?.seconds != null && ' · ' + Math.ceil(leg.seconds / 60) + ' min'}{' '}
                          {r.place && ' · ' + r.place}
                        </small>
                      </button>
                      <a
                        title={'Google Maps · only leg ' + (i + 1)}
                        href={mapsLinks(prev, [point(r)])[0].href}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Navigation size={18} />
                      </a>
                    </div>
                  )
                })}
              </div>
              <div className="plan-foot">
                <GoogleRoute start={start} stops={stops} planned />
                <button
                  className="text start-again"
                  onClick={() => {
                    setRoute(null)
                    setIds([])
                    setFocus(null)
                  }}
                >
                  <Undo2 />
                  New route
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="route-head">
                <div className="between">
                  <h3>{ids.length} of 12 selected</h3>
                  <button
                    className="text"
                    disabled={busy}
                    onClick={() => {
                      setIds([])
                      setFocus(null)
                      setError('')
                    }}
                  >
                    Clear
                  </button>
                </div>
                <div className="between">
                  <Filters {...{ category, setCategory }} />
                  <button className="text" disabled={busy || ids.length >= 12} onClick={nearby}>
                    <Plus size={15} />
                    Within 1 km
                  </button>
                </div>
                {otherIssues.length > 0 && ids.length < 12 ? (
                  <button
                    className="text"
                    disabled={busy}
                    onClick={() => {
                      setError('')
                      setIds([...ids, ...otherIssues.map((r) => r.id)].slice(0, 12))
                    }}
                  >
                    {' '}
                    <Plus size={16} /> Add from the same video (
                    {Math.min(otherIssues.length, 12 - ids.length)})
                  </button>
                ) : (
                  <small>
                    Find stops near {selected[0] ? code(selected[0].id) : 'the starting point'}.
                  </small>
                )}
              </div>
              <div className="scroll-list">
                {listed.map((r) => (
                  <ReportRow
                    key={r.id}
                    report={r}
                    locateReport={(job) => {
                      setFocus({ coords: point(job), zoom: 16, id: job.id })
                      if (window.innerWidth <= 760)
                        board.current?.scrollIntoView({ behavior: 'smooth' })
                    }}
                    selected={ids.includes(r.id)}
                    select={update}
                    open={open}
                    staff
                  />
                ))}
                {!listed.length && <Empty />}
              </div>
              <div className="plan-foot">
                <ErrorLine error={error} />
                <small>
                  Optimise the order or send the stops directly to Google Maps. Routing services
                  receive the coordinates.
                </small>
                <button disabled={!ids.length || busy} className="btn primary" onClick={optimize}>
                  {busy ? <Busy /> : <Route />}
                  {busy ? 'Finding the fastest route…' : 'Optimise route'}
                </button>
                {!busy && <GoogleRoute start={start} stops={stops} />}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  )
}
