import React, { useEffect, useRef, useState } from 'react'
import {
  LocateFixed,
  Check,
  ArrowRight,
  School,
  Hospital,
  ChevronDown,
  MapPin,
  ScanEye,
  PenLine,
} from 'lucide-react'
import {
  categories,
  CENTER,
  nearby,
  code,
  reportTitles,
  facilityName,
  PRIORITY_RADIUS,
} from '../shared.mjs'
import { api, Modal, Busy, ErrorLine, coord, locate, useTask, icons } from './ui'
import CityMap from './CityMap'
import Evidence from './Evidence'
import VideoReview from './VideoReview'

export function SiteNotice({ site, checked }) {
  if (checked === false)
    return (
      <small className="hint">Nearby places unavailable. Staff should check this location.</small>
    )
  if (!site) return null
  const Icon = ['hospital', 'clinic'].includes(site.kind) ? Hospital : School
  return (
    <div className="priority-notice">
      <Icon size={19} />
      <div>
        <strong>High priority</strong>
        <span>
          {site.metres === 0 ? 'At ' : site.metres + ' m from '}
          {facilityName(site)}
        </span>
        {site.name && (
          <small>
            {site.kind} · within {PRIORITY_RADIUS} m
          </small>
        )}
      </div>
    </div>
  )
}

export function ReportForm({ initial, close, data, refresh, notify, open }) {
  const [coords, setCoords] = useState(initial)
  const [media, setMedia] = useState(null)
  const [initialFrame, setInitialFrame] = useState('')
  const manualPin = useRef(initial)
  const previousPin = useRef(initial)
  const [focus, setFocus] = useState({ coords: initial || CENTER, zoom: initial ? 17 : 14 })
  const [locating, setLocating] = useState(!initial),
    [place, setPlace] = useState(null)
  const [image, setImage] = useState(''),
    [clip, setClip] = useState(null),
    [loading, setLoading] = useState(false)
  const [suggestion, setSuggestion] = useState(null),
    [manual, setManual] = useState('')
  const [note, setNote] = useState(''),
    [distinct, setDistinct] = useState(false)
  const { busy, run, error, setError } = useTask(),
    sequence = useRef(0)
  const hasMedia = !!image
  const analysis = image && data.vision && suggestion?.image === image ? suggestion : null
  const checking = !!(image && data.vision && !analysis)
  const category = manual || analysis?.category || 'Other'
  const Icon = icons[category]
  const duplicates =
    coords && (!checking || manual) && (hasMedia || note.trim())
      ? nearby(data.reports, coords, category)
      : []
  const location = place?.coords === coords ? place : null
  function choose(p, center = false, source = 'manual') {
    sequence.current++
    if (source === 'manual') manualPin.current = p
    if (source !== 'media') previousPin.current = p
    setCoords(p)
    setLocating(false)
    setError('')
    if (center) setFocus({ coords: p, zoom: 17 })
  }
  function attachment(next) {
    setMedia(next)
    if (next?.gps && !manualPin.current) choose(next.gps, true, 'media')
    if (!next && media?.gps && coords === media.gps) {
      const fallback = previousPin.current
      choose(fallback, !!fallback, 'restore')
      if (!fallback) current()
    }
  }
  async function current() {
    const id = ++sequence.current
    setLocating(true)
    try {
      const p = await locate()
      if (id === sequence.current) choose(p, true, 'device')
    } catch {
      if (id === sequence.current) {
        setLocating(false)
        if (coords) setError('Could not locate you. Your selected pin is unchanged.')
      }
    }
  }
  useEffect(() => {
    if (!initial) current()
    return () => {
      sequence.current++
    }
  }, [])
  useEffect(() => {
    if (!coords || clip) return
    let active = true
    const timer = setTimeout(() => {
      api('place', { coords })
        .then((result) => {
          if (active) setPlace({ ...result, coords })
        })
        .catch(() => {
          if (active) setPlace({ checked: false, coords })
        })
    }, 180)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [coords, clip])
  useEffect(() => {
    if (!image || !data.vision) {
      setSuggestion(null)
      return
    }
    let active = true
    const timer = setTimeout(async () => {
      try {
        const result = await api('screen', { image, coords })
        if (active) setSuggestion({ ...result, image, coords })
      } catch {
        if (active) setSuggestion({ image, unavailable: true })
      }
    }, 320)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [image, data.vision, coords])
  useEffect(() => {
    setDistinct(false)
    setError('')
  }, [category, coords, image, clip])
  function changeImage(value) {
    setImage(value)
    if (!value) setManual('')
  }
  function submit(e) {
    e.preventDefault()
    run(async () => {
      if (!coords) throw new Error('Tap the map to set the issue location.')
      if (!hasMedia && note.trim().length < 4)
        throw new Error('Add a photo, a video or a short note.')
      if (duplicates.length && !distinct) throw new Error('Please check the nearby report first.')
      try {
        const details = {
          coords,
          distinct,
          description: media?.demo ? ('[Demo · simulated GPS] ' + note).trim() : note,
          category: manual || analysis?.category || undefined,
        }
        const { id } = await api('reports', { ...details, image })
        await refresh()
        open(id)
        notify('Report ' + code(id) + ' submitted.')
      } catch (err) {
        if (err.status === 409 && err.data?.category) setManual(err.data.category)
        await refresh()
        throw err
      }
    })
  }
  if (clip)
    return (
      <VideoReview
        {...{ clip, media, close, coords, data, notify, refresh, open, locating, SiteNotice }}
        defaultCategory={manual}
        initialNote={note}
        remove={() => {
          attachment(null)
          setClip(null)
          setInitialFrame('')
          changeImage('')
        }}
        useFrame={(image, pin) => {
          if (pin) choose(pin, true)
          setInitialFrame(image)
          setLoading(true)
          setClip(null)
        }}
      />
    )
  return (
    <Modal title="Report an issue" sub="Resident" onClose={close} wide>
      <form className="stack quick-report" onSubmit={submit}>
        <p className="intro">
          Add a photo or video and check the pin. CivicLens fills in the details.
        </p>
        <fieldset disabled={busy}>
          <div className="split-form">
            <div className="stack">
              <div className="between">
                <strong>Photo or video</strong>
                <small>One attachment</small>
              </div>
              <Evidence
                initialFrame={initialFrame}
                value={image}
                change={changeImage}
                onClip={setClip}
                onLoading={setLoading}
                onMedia={attachment}
              />
              {hasMedia && (
                <div className="automatic" aria-live="polite">
                  {checking && !manual ? (
                    <>
                      <Busy /> Checking photo…
                    </>
                  ) : (
                    <>
                      <Icon color={categories[category].color} />
                      <div>
                        <strong>{reportTitles[category]}</strong>
                        <small>
                          {manual
                            ? 'Your choice'
                            : analysis?.category
                              ? 'AI suggestion'
                              : 'Staff review'}{' '}
                          · {categories[category].department}
                        </small>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
            <div className="stack">
              <div className="between">
                <strong>Issue location</strong>
                <button
                  type="button"
                  className="text"
                  onClick={current}
                  disabled={locating || loading}
                >
                  {locating ? <Busy /> : <LocateFixed size={16} />}{' '}
                  {locating ? 'Locating…' : 'Use my location'}
                </button>
              </div>
              <CityMap
                small
                focus={focus}
                spot={coords}
                choose={choose}
                onLocated={(p) => choose(p, true)}
              />
              <small className={coords ? 'pin-caption' : 'hint'}>
                {coords ? (
                  <>
                    <MapPin size={14} />
                    {media?.gps === coords ? media.kind + ' GPS · ' : ''}
                    {coord(coords)} · Tap to move pin
                  </>
                ) : locating ? (
                  'Finding your location…'
                ) : (
                  'Location unavailable. Tap the map to set the pin.'
                )}
              </small>
              {media && (
                <div className="gps-hint">
                  {media.demo && <strong>Demo with simulated GPS. </strong>}
                  {!media.gps ? (
                    'No supported GPS tag found. Check the map pin.'
                  ) : coords === media.gps ? (
                    'Check the capture location before posting it publicly.'
                  ) : (
                    <button
                      type="button"
                      className="text"
                      onClick={() => choose(media.gps, true, 'media')}
                    >
                      Use {media.kind.toLowerCase()} GPS · {coord(media.gps)}
                    </button>
                  )}
                </div>
              )}
              {coords &&
                (!location ? (
                  <small>
                    <Busy /> Checking nearby places…
                  </small>
                ) : (
                  <SiteNotice {...location} />
                ))}
            </div>
          </div>
          <details className="optional-fields">
            <summary>
              <PenLine size={16} />
              Note and category <small>Optional</small>
              <ChevronDown size={17} />
            </summary>
            <div className="optional-grid">
              <label>
                Category
                <select value={manual} onChange={(e) => setManual(e.target.value)}>
                  <option value="">
                    Automatic{analysis?.category ? ' · ' + analysis.category : ''}
                  </option>
                  {Object.keys(categories).map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Note
                <input
                  placeholder="e.g. By the north gate"
                  maxLength={media?.demo ? 775 : 800}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            </div>
          </details>
          {duplicates.length > 0 && (
            <div className="duplicates">
              <strong>Similar reports within 100 m</strong>
              <small>Upvote an existing report or confirm this is a separate issue.</small>
              {duplicates.map((r) => (
                <div key={r.id}>
                  <button className="text" type="button" onClick={() => open(r.id)}>
                    {analysis?.coords === coords && analysis?.match === r.id && (
                      <ScanEye size={15} />
                    )}
                    {code(r.id)} · {r.title}
                    <ArrowRight size={14} />
                  </button>
                </div>
              ))}
              <label className="check">
                <input
                  type="checkbox"
                  checked={distinct}
                  onChange={(e) => setDistinct(e.target.checked)}
                />
                This is a different issue
              </label>
            </div>
          )}
        </fieldset>
        <ErrorLine error={error} />
        <div className="form-foot">
          <small>Your pin, photo and note are public. Cover private details first.</small>
          <button
            className="btn primary"
            disabled={
              busy ||
              loading ||
              locating ||
              !coords ||
              (!hasMedia && note.trim().length < 4) ||
              (checking && !manual) ||
              !!(duplicates.length && !distinct)
            }
          >
            {busy ? <Busy /> : <Check />}
            {busy ? 'Submitting…' : 'Submit report'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
