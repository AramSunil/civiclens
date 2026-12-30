import React, { useEffect, useRef, useState } from 'react'
import {
  Check,
  LocateFixed,
  MapPin,
  Plus,
  ScanLine,
  Trash2,
  TriangleAlert,
  Video,
} from 'lucide-react'
import { categories, CENTER, clipTime, code, issueConflicts, MAX_ISSUES } from '../shared.mjs'
import { api, Busy, coord, ErrorLine, locate, Modal, useTask } from './ui'
import CityMap from './CityMap'

function still(video, size) {
  const c = document.createElement('canvas')
  const scale = Math.min(1, size / Math.max(video.videoWidth, video.videoHeight))
  c.width = Math.max(1, Math.round(video.videoWidth * scale))
  c.height = Math.max(1, Math.round(video.videoHeight * scale))
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.9)
}

function PinCheck({ coords, SiteNotice }) {
  const [result, setResult] = useState()
  useEffect(() => {
    if (!coords) return
    let active = true
    const timer = setTimeout(() => {
      api('place', { coords })
        .catch(() => ({ checked: false }))
        .then((data) => {
          if (active) setResult({ ...data, coords })
        })
    }, 180)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [coords])
  if (!coords) return null
  if (result?.coords !== coords)
    return (
      <small>
        <Busy /> Checking nearby places…
      </small>
    )
  return <SiteNotice {...result} />
}

export default function VideoReview({
  clip,
  media,
  close,
  coords,
  data,
  notify,
  refresh,
  open,
  locating,
  SiteNotice,
  defaultCategory,
  initialNote,
  remove,
  useFrame,
}) {
  const player = useRef(),
    strip = useRef()
  const [url, setUrl] = useState(''),
    [playingTime, setTime] = useState(0),
    [canPlay, setCanPlay] = useState(false)
  const [scan, setScan] = useState(),
    [scanError, setScanError] = useState(''),
    [attempt, setAttempt] = useState(0)
  const [issues, setIssues] = useState([]),
    [index, setIndex] = useState(0)
  const [expired, setExpired] = useState(false)
  const { run, busy, error, setError } = useTask()
  const current = issues[index]
  const pin = current?.pin || coords
  const [focus, setFocus] = useState({ coords: coords || CENTER, zoom: coords ? 16 : 14 })
  const tickets = issues.map((issue) => ({
    coords: issue.pin || coords,
    at: issue.at,
    category: issue.category,
    distinct: issue.distinct,
    description: media.demo ? ('[Demo · simulated GPS] ' + issue.note).trim() : issue.note,
  }))
  const conflicts = issueConflicts(tickets, data.reports)
  const needsCheck = (i) => !tickets[i].coords || (conflicts[i].length > 0 && !tickets[i].distinct)
  const problem = issues.findIndex((_, i) => needsCheck(i))
  useEffect(() => {
    const src = URL.createObjectURL(clip)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [clip])
  useEffect(() => {
    let active = true,
      key
    function discard() {
      if (key) api('discard-clip', { key }).catch(() => {})
    }
    setScanError('')
    setScan(undefined)
    const body = new FormData()
    body.append('clip', clip)
    api('scan-clip', body)
      .then((result) => {
        key = result.key
        if (!active) return discard()
        setScan(result)
        setExpired(false)
        // An expired preview can be rebuilt without losing the resident's changes.
        setIssues((old) =>
          old.length
            ? old
            : result.issues.map((item, i) => ({
                ...item,
                category: (!i && defaultCategory) || item.category,
                note: i ? '' : initialNote.slice(0, media.demo ? 775 : 800),
              })),
        )
      })
      .catch((e) => {
        if (active) setScanError(e.message)
      })
    return () => {
      active = false
      discard()
    }
  }, [clip, attempt])
  useEffect(() => {
    if (!current || !canPlay) return
    player.current.pause()
    player.current.currentTime = current.at
  }, [canPlay, index, current?.at])
  useEffect(() => {
    if (pin) setFocus({ coords: pin, zoom: 16 })
  }, [index, pin])
  useEffect(() => {
    const row = strip.current
    if (row?.children[index]) row.scrollLeft = row.children[index].offsetLeft - 6
  }, [index, issues.length])
  function retry() {
    setError('')
    setAttempt((n) => n + 1)
  }
  function edit(patch) {
    setError('')
    setIssues((old) => old.map((issue, i) => (i === index ? { ...issue, ...patch } : issue)))
  }
  function move(p) {
    if (busy) return
    edit({ pin: p, distinct: false })
  }
  function applyAll() {
    setIssues((old) => old.map((issue) => ({ ...issue, pin, distinct: false })))
    setError('')
  }
  function choose(i) {
    setError('')
    if (i === index && canPlay) {
      player.current.pause()
      player.current.currentTime = current.at
    }
    setIndex(i)
  }
  function drop() {
    setIssues(issues.filter((_, i) => i !== index))
    setIndex(Math.min(index, issues.length - 2))
    setError('')
  }
  function mark(add) {
    const v = player.current
    v.pause()
    if (v.currentTime >= scan.duration && v.duration > scan.duration + 0.1)
      return setError('Choose a moment in the first 30 seconds.')
    const at = Math.min(Math.floor(v.currentTime * 10) / 10, Math.max(0, scan.duration - 0.05))
    const frame = { at, thumb: still(v, 384), manual: true }
    if (!add) return edit(frame)
    setError('')
    setIssues([...issues, { ...frame, category: 'Other', note: '', pin }])
    setIndex(issues.length)
  }
  function submit(e) {
    e.preventDefault()
    if (!scan || expired) return
    if (problem !== -1) {
      choose(problem)
      setError('Check the pin or possible duplicate for issue ' + (problem + 1) + '.')
      return
    }
    run(async () => {
      let result
      try {
        result = await api('reports', { clipKey: scan.key, issues: tickets })
      } catch (err) {
        if (err.status === 410) setExpired(true)
        if (err.status === 409) {
          setIndex(err.data.index)
          await refresh()
        }
        throw err
      }
      await refresh()
      open(result.id)
      notify(
        result.ids.length === 1
          ? 'Report ' + code(result.id) + ' submitted.'
          : result.ids.length +
              ' reports submitted · ' +
              code(result.id) +
              ' to ' +
              code(result.ids.at(-1)),
      )
    })
  }
  return (
    <Modal
      title="Review video issues"
      sub="Resident"
      wide
      onClose={() => {
        if (!busy) close()
      }}
    >
      <form className="stack quick-report clip-review" onSubmit={submit}>
        <fieldset disabled={busy}>
          {!scan && !scanError && (
            <div className="scan-progress" role="status">
              <Busy />
              Scanning the first 30 seconds for separate issues…
            </div>
          )}
          {scanError && (
            <div>
              <ErrorLine error={scanError} />
              <button type="button" className="text" onClick={retry}>
                Retry scan
              </button>
            </div>
          )}
          {scan && (
            <>
              <div className="between clip-summary">
                <strong>
                  {issues.length} {issues.length === 1 ? 'report' : 'reports'} from one video
                </strong>
                <small>
                  {scan.automatic
                    ? 'Check the suggestions before submitting.'
                    : 'Automatic detection unavailable. Mark issues during playback.'}
                </small>
              </div>
              <div className="cue-list" ref={strip} aria-label="Issues in this video">
                {issues.map((item, i) => (
                  <button
                    type="button"
                    key={i}
                    onClick={() => choose(i)}
                    aria-pressed={i === index}
                  >
                    <img alt="" src={item.thumb} />
                    <span>
                      <strong>
                        {i + 1}. {item.category}
                      </strong>
                      <small>
                        {clipTime(item.at)}
                        {needsCheck(i) ? ' · Check' : ''}
                      </small>
                    </span>
                    {needsCheck(i) ? (
                      <TriangleAlert size={15} />
                    ) : i === index ? (
                      <Check size={16} />
                    ) : null}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="split-form">
            <div className="stack">
              <div className="between">
                <strong>
                  <Video size={16} /> Video {canPlay && '· ' + clipTime(playingTime)}
                </strong>
                <button type="button" className="text danger" onClick={remove}>
                  Change file
                </button>
              </div>
              <video
                controls
                playsInline
                muted
                ref={player}
                src={url || undefined}
                className="review-player"
                onLoadedData={() => setCanPlay(true)}
                onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                onError={() => setCanPlay(false)}
              />
              {!canPlay && scan && (
                <small>Preview unavailable. Check the suggested frames above.</small>
              )}
              {canPlay && scan && (
                <div className="clip-actions">
                  <button
                    type="button"
                    className="btn secondary compact"
                    disabled={issues.length >= MAX_ISSUES}
                    onClick={() => mark(true)}
                  >
                    <Plus />
                    Add issue here
                  </button>
                  <button type="button" className="text" onClick={() => mark(false)}>
                    Set time to {clipTime(playingTime)}
                  </button>
                </div>
              )}
              {canPlay && (
                <button
                  type="button"
                  className="text still-action"
                  onClick={() => useFrame(still(player.current, 1280), pin)}
                >
                  <ScanLine size={15} />
                  Send just this frame instead
                </button>
              )}
            </div>
            <div className="stack">
              {scan && current ? (
                <>
                  <div className="between">
                    <strong>
                      Issue {index + 1} · {clipTime(current.at)}
                    </strong>
                    {issues.length > 1 && (
                      <button type="button" className="text danger" onClick={drop}>
                        <Trash2 size={15} />
                        Remove issue
                      </button>
                    )}
                  </div>
                  <CityMap small focus={focus} spot={pin} choose={move} onLocated={move} />
                  <small className="pin-caption">
                    <MapPin size={14} />
                    {pin
                      ? coord(pin) + ' · Tap to move'
                      : locating
                        ? 'Locating…'
                        : 'Tap the map to set this pin'}
                  </small>
                  <div className="clip-actions">
                    {media.gps && (
                      <button type="button" className="text" onClick={() => move(media.gps)}>
                        Video GPS
                      </button>
                    )}
                    <button
                      type="button"
                      className="text"
                      onClick={() =>
                        run(async () => edit({ pin: await locate(), distinct: false }))
                      }
                    >
                      <LocateFixed size={14} />
                      My location
                    </button>
                    {pin && issues.length > 1 && (
                      <button type="button" className="text" onClick={applyAll}>
                        Use pin for all
                      </button>
                    )}
                  </div>
                  <PinCheck coords={pin} SiteNotice={SiteNotice} />
                </>
              ) : (
                <div className="scan-help">
                  Each issue can have its own map pin, category and repair status. You can add
                  missed issues during playback.
                </div>
              )}
            </div>
          </div>
          {scan && current && (
            <>
              <div className="clip-explainer">
                {media.demo && <strong>Demo · simulated GPS. </strong>}
                {media.gps ? 'The video has one GPS pin. ' : 'No supported GPS tag. '}
                {issues.length > 1
                  ? 'If you moved while recording, select each issue and place its pin.'
                  : 'Play or scrub the video and select Add issue here to mark another problem.'}
              </div>
              <div className="optional-grid">
                <label>
                  Category for issue {index + 1}
                  <select
                    value={current.category}
                    onChange={(e) => edit({ category: e.target.value, distinct: false })}
                  >
                    {Object.keys(categories).map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Note for issue {index + 1} (optional)
                  <input
                    value={current.note}
                    maxLength={media.demo ? 775 : 800}
                    placeholder={categories[current.category].department}
                    onChange={(e) => edit({ note: e.target.value })}
                  />
                </label>
              </div>
              {!!conflicts[index]?.length && (
                <div className="duplicates">
                  <strong>
                    Similar issue within 100 m · {conflicts[index].slice(0, 4).join(', ')}
                  </strong>
                  <small>
                    Remove repeated views of the same problem or confirm they are separate.
                  </small>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!current.distinct}
                      onChange={(e) => edit({ distinct: e.target.checked })}
                    />
                    This is a different issue
                  </label>
                </div>
              )}
            </>
          )}
        </fieldset>
        <ErrorLine error={error} />
        {scan && (
          <div className="form-foot">
            <small>
              Pins and notes are public. Only you and approved staff can view the first 30 seconds,
              saved without sound.
            </small>
            {expired ? (
              <button type="button" className="btn primary" onClick={retry}>
                Refresh preview
              </button>
            ) : (
              <button className="btn primary" disabled={busy}>
                {busy ? <Busy /> : <Check />}
                {busy
                  ? 'Working…'
                  : problem !== -1
                    ? 'Check issue ' + (problem + 1)
                    : issues.length === 1
                      ? 'Submit report'
                      : 'Submit ' + issues.length + ' reports'}
              </button>
            )}
          </div>
        )}
      </form>
    </Modal>
  )
}
