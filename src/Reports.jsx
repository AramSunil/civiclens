import React, { useEffect, useState, useRef } from 'react'
import { ChevronUp, MapPin, Check, Clock3, ShieldCheck, RotateCcw } from 'lucide-react'
import { categories, code, point, urgency, cost, inQueue, clipTime } from '../shared.mjs'
import {
  api,
  request,
  Modal,
  Status,
  Busy,
  ErrorLine,
  coord,
  useTask,
  when,
  money,
  Photo,
} from './ui'
import CityMap from './CityMap'
import Evidence from './Evidence'
import { SiteNotice } from './QuickReport'

function ClipPlayer({ id, at }) {
  const player = useRef()
  function jump() {
    if (player.current && at != null) player.current.currentTime = at
  }
  const [src, setSrc] = useState(''),
    [error, setError] = useState('')
  useEffect(() => {
    let url,
      active = true
    request('reports/' + id + '/clip')
      .then(async (res) => {
        if (!res.ok) throw new Error('Clip unavailable for this account.')
        const blob = await res.blob()
        if (active) {
          url = URL.createObjectURL(blob)
          setSrc(url)
        }
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])
  return error ? (
    <ErrorLine error={error} />
  ) : src ? (
    <>
      {at != null && (
        <button type="button" className="text clip-jump" onClick={jump}>
          Jump to {clipTime(at)}
        </button>
      )}
      <video
        className="private-clip"
        ref={player}
        onLoadedMetadata={jump}
        controls
        playsInline
        muted
        src={src}
      />
    </>
  ) : (
    <Busy />
  )
}

function WorkForm({ r, user, refresh, notify, reload }) {
  const [quantity, setQuantity] = useState(r.quantity),
    [image, setImage] = useState(''),
    [note, setNote] = useState('')
  const { run, busy, error } = useTask()
  const admin = user.role === 'admin',
    starting = r.status === 'Reported'
  function update(status) {
    run(async () => {
      await api('reports/' + r.id + '/status', { note, quantity: Number(quantity), status, image })
      await refresh()
      reload()
      notify('Report updated.')
    })
  }
  return (
    <div className="work-form stack">
      <h3>{admin ? 'Verify repair' : starting ? 'Plan the work' : 'Submit repair for review'}</h3>
      {!admin && (
        <div className="pair">
          <label>
            Quantity ({categories[r.category].unit})
            <input
              type="number"
              min=".01"
              step=".01"
              max="100000"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
          <div>
            <small>Estimated cost</small>
            <h3>{money(Number(quantity) * r.rate)}</h3>
            <small>
              {money(r.rate)} per {categories[r.category].unit}
            </small>
          </div>
        </div>
      )}
      {!starting && !admin && (
        <>
          <strong>After photo required</strong>
          <Evidence value={image} change={setImage} />
        </>
      )}
      <label>
        Public update
        <textarea
          value={note}
          rows={2}
          maxLength={400}
          onChange={(e) => setNote(e.target.value)}
          placeholder={admin ? 'Reason required if returning to crew' : 'Optional work note'}
        />
      </label>
      <ErrorLine error={error} />
      {admin ? (
        <div className="actions">
          <button
            disabled={busy}
            className="btn primary compact"
            onClick={() => update('Resolved')}
          >
            <ShieldCheck />
            Verify & close
          </button>
          <button
            disabled={busy}
            className="btn secondary compact"
            onClick={() => update('In progress')}
          >
            <RotateCcw />
            Return to crew
          </button>
        </div>
      ) : (
        <button
          disabled={busy}
          className="btn primary"
          onClick={() => update(starting ? 'In progress' : 'In review')}
        >
          {busy ? <Busy /> : <Check />}
          {starting ? 'Start work' : 'Submit for verification'}
        </button>
      )}
    </div>
  )
}

export function ReportDetails({ report: r, user, close, refresh, auth, notify, reports, open }) {
  const [events, setEvents] = useState([]),
    [loadError, setLoadError] = useState(''),
    { busy, error, run } = useTask()
  const [focus] = useState({ coords: point(r), zoom: 16 })
  const { factors, label, score } = urgency(r)
  const reviewer = user?.role === 'admin' && r.status === 'In review'
  const staff = user?.role === 'municipality' && user.access === 'approved' && inQueue(r)
  const latest = events.find((e) => e.status === 'In review')
  const related = r.videoGroup
    ? reports
        .filter((item) => item.videoGroup === r.videoGroup)
        .sort((a, b) => a.videoAt - b.videoAt || a.id - b.id)
    : []
  function reload() {
    api('reports/' + r.id + '/events')
      .then(setEvents)
      .catch((e) => setLoadError(e.message))
  }
  useEffect(reload, [r.id, r.status])
  function vote() {
    if (!user) return auth('signin', 'resident', { type: 'detail', id: r.id })
    run(async () => {
      await api('reports/' + r.id + '/vote', { vote: !r.voted })
      await refresh()
    })
  }
  return (
    <Modal
      title={r.title}
      sub={code(r.id) + '  /  ' + r.category + (r.sample ? '  /  Sample' : '')}
      onClose={close}
      wide
    >
      <div className="split-form detail">
        <div className="stack">
          <div className="between">
            <Status value={r.status} />
            <small>{when(r.created)}</small>
          </div>
          <div className="place">
            <MapPin />
            {r.place}
          </div>
          <CityMap small focus={focus} spot={point(r)} />
          <small>{coord(point(r))}</small>
          {r.description && <p className="description">{r.description}</p>}
          {!!r.video && (
            <div>
              <strong>Report video</strong>
              {user?.access === 'approved' && (r.mine || user.role !== 'resident') ? (
                <ClipPlayer id={r.id} at={r.videoAt} />
              ) : (
                <p className="muted">Visible to the reporter and approved staff.</p>
              )}
              {related.length > 1 && (
                <div className="related-clips">
                  <strong>{related.length} reports from this video</strong>
                  {related.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      disabled={item.id === r.id}
                      onClick={() => open(item.id)}
                    >
                      <span>{clipTime(item.videoAt)}</span>
                      <strong>
                        {code(item.id)} · {item.category}
                      </strong>
                      <Status value={item.status} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="proof">
            {!r.video && !!(r.photo || r.sample || latest) && (
              <div>
                <strong>Before</strong>
                {r.photo || r.sample ? <Photo report={r} /> : <small>No photo attached</small>}
              </div>
            )}
            {latest && (
              <div>
                <strong>After</strong>
                {latest.photo ? (
                  <Photo report={r} photo={latest.photo} />
                ) : (
                  <small>Sample entry without evidence</small>
                )}
              </div>
            )}
          </div>
          {r.status !== 'Resolved' && (!user || user.role === 'resident') && (
            <button
              disabled={busy}
              className={'btn ' + (r.voted ? 'primary' : 'secondary')}
              onClick={vote}
            >
              <ChevronUp />
              {r.voted ? 'Upvoted' : 'Upvote'} · {r.votes}
            </button>
          )}
          <ErrorLine error={error} />
        </div>
        <div className="stack">
          <div className="explain">
            <div className="between">
              <strong>{categories[r.category].department}</strong>
              <span className={'priority ' + label}>
                {label} · {score}/100
              </span>
            </div>
            <p>
              {r.impact} impact · {r.site ? 'Priority area' : r.context}
            </p>
            <small>
              {Object.entries(factors)
                .map(([k, v]) => k + ' +' + v)
                .join('  ·  ')}
            </small>
            <p>
              Estimate <b>{money(cost(r))}</b> · {r.quantity} {categories[r.category].unit} ×{' '}
              {money(r.rate)}
            </p>
          </div>
          <SiteNotice site={r.site} checked={r.locationChecked} />
          {(staff || reviewer) && (
            <WorkForm key={r.status} {...{ r, user, refresh, notify, reload }} />
          )}
          <h3>
            <Clock3 size={17} />
            Report history
          </h3>
          <ErrorLine error={loadError} />
          <div className="history">
            {events.map((e) => (
              <div key={e.id}>
                <strong>{e.status}</strong>
                <small>{when(e.created)}</small>
                <p>{e.note}</p>
                {e.photo && e.id !== latest?.id && e.status !== 'Reported' && (
                  <a target="_blank" rel="noreferrer" href={'/api/photos/' + e.photo}>
                    View evidence
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}
