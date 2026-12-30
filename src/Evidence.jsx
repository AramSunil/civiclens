import React, { useEffect, useRef, useState } from 'react'
import { Camera, ScanLine, Trash2, Undo2, Images, MapPinned } from 'lucide-react'
import { ErrorLine } from './ui'
import { mediaLocation } from './mediaLocation.mjs'

const samples = [
  ['Pothole', '01-hospital-pothole.jpg'],
  ['Waste', '02-school-waste.jpg'],
  ['Drain video', '03-street-drain.mp4'],
  ['Three issues · video', '05-three-issues.mp4'],
]

// Photos use the flattened canvas. Residents can also send a short private clip.
export default function Evidence({ value, change, onClip, onLoading, onMedia, initialFrame }) {
  const [dragging, setDragging] = useState(false)
  const [loading, setLoading] = useState(false)
  const [playbackError, setPlaybackError] = useState(false)
  const resident = !!onClip
  function processing(next) {
    setLoading(next)
    onLoading?.(next)
  }
  const [source, setSource] = useState(initialFrame || ''),
    [video, setVideo] = useState(''),
    [error, setError] = useState(''),
    [quality, setQuality] = useState('')
  const [marks, setMarks] = useState([]),
    canvas = useRef(),
    file = useRef(),
    player = useRef(),
    image = useRef()
  useEffect(
    () => () => {
      if (video) URL.revokeObjectURL(video)
    },
    [video],
  )
  useEffect(() => {
    if (!source) return
    const img = new Image()
    img.onload = () => {
      image.current = img
      const c = canvas.current
      if (!c) return
      c.width = img.width
      c.height = img.height
      draw(marks)
      processing(false)
    }
    img.src = source
    return () => {
      img.onload = null
    }
  }, [source])
  function draw(list) {
    const c = canvas.current,
      ctx = c.getContext('2d')
    ctx.drawImage(image.current, 0, 0)
    ctx.fillStyle = '#182831'
    for (const p of list) {
      ctx.beginPath()
      ctx.arc(p.x, p.y, Math.max(c.width, c.height) * 0.052, 0, Math.PI * 2)
      ctx.fill()
    }
    change(c.toDataURL('image/jpeg', 0.86))
  }
  function mask(e) {
    const c = canvas.current,
      rect = c.getBoundingClientRect()
    const list = [
      ...marks,
      {
        x: ((e.clientX - rect.left) * c.width) / rect.width,
        y: ((e.clientY - rect.top) * c.height) / rect.height,
      },
    ]
    setMarks(list)
    draw(list)
  }
  function capture(el) {
    const w = el.videoWidth || el.naturalWidth,
      h = el.videoHeight || el.naturalHeight
    if (!w || !h) {
      setError('Wait for the video to load.')
      processing(false)
      return
    }
    const c = document.createElement('canvas'),
      scale = Math.min(1, 1280 / Math.max(w, h))
    c.width = Math.round(w * scale)
    c.height = Math.round(h * scale)
    const ctx = c.getContext('2d')
    ctx.drawImage(el, 0, 0, c.width, c.height)
    const data = ctx.getImageData(0, 0, c.width, c.height).data
    let total = 0,
      n = 0
    for (let i = 0; i < data.length; i += 64) {
      total += (data[i] + data[i + 1] + data[i + 2]) / 3
      n++
    }
    setQuality(
      total / n < 40
        ? 'This photo may be too dark to review.'
        : total / n > 230
          ? 'This photo may be overexposed.'
          : Math.min(w, h) < 220
            ? 'Low resolution. Consider choosing a clearer photo.'
            : '',
    )
    setError('')
    onClip?.(null)
    setMarks([])
    setSource(c.toDataURL('image/jpeg', 0.94))
    setVideo('')
  }
  function load(e) {
    const f = e.target.files[0]
    e.target.value = ''
    selectFile(f)
  }
  async function sample(name) {
    processing(true)
    try {
      const response = await fetch('/gps-samples/' + name)
      if (!response.ok) throw new Error()
      const blob = await response.blob()
      await selectFile(new File([blob], name, { type: blob.type }))
    } catch {
      setError('Could not load that sample. Try a file from your device.')
      processing(false)
    }
  }
  async function selectFile(f) {
    if (!f) return processing(false)
    setError('')
    setPlaybackError(false)
    const isVideo = f.type.startsWith('video/')
    if (!isVideo && !f.type.startsWith('image/')) {
      processing(false)
      return setError('Choose a photo or video.')
    }
    if (isVideo ? resident && f.size > 40 * 1024 * 1024 : f.size > 20000000) {
      processing(false)
      return setError(
        isVideo ? 'Select a video up to 40 MB.' : 'Select an image smaller than 20 MB.',
      )
    }
    processing(true)
    const gps = onMedia ? await mediaLocation(f) : null
    const selected = () =>
      onMedia?.({
        gps,
        kind: isVideo ? 'Video' : 'Photo',
        demo: samples.some(([, name]) => name === f.name),
      })
    if (isVideo) {
      selected()
      if (resident) onClip(f)
      else setVideo(URL.createObjectURL(f))
      processing(false)
      return
    }
    const img = new Image(),
      url = URL.createObjectURL(f)
    img.onload = () => {
      selected()
      capture(img)
      URL.revokeObjectURL(url)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      processing(false)
      setError('Use a supported image such as a JPEG or PNG.')
    }
    img.src = url
  }
  function remove() {
    onMedia?.(null)
    onClip?.(null)
    setVideo('')
    setMarks([])
    setSource('')
    setError('')
    setQuality('')
    change('')
  }
  return (
    <div className="evidence">
      <input
        ref={file}
        hidden
        type="file"
        aria-label="Choose a photo or video"
        accept="image/*,video/*"
        onChange={load}
      />
      {!source && !video && (
        <button
          type="button"
          className={'upload ' + (resident ? 'media-upload ' : '') + (dragging ? 'dragging' : '')}
          disabled={loading}
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            if (!loading) selectFile(e.dataTransfer.files[0])
          }}
          onClick={() => file.current.click()}
        >
          {resident ? (
            <>
              <span>
                <Images />
              </span>
              <strong>{loading ? 'Preparing attachment…' : 'Add a photo or video'}</strong>
              <small>Choose a file or drop it here</small>
              <small>Photos up to 20 MB · Videos up to 40 MB</small>
              <small>Local video scan · First 30 seconds</small>
            </>
          ) : (
            <>
              <Camera />
              Add a photo or video frame
            </>
          )}
        </button>
      )}
      {resident && !source && !video && (
        <details className="try-gps">
          <summary>
            <MapPinned size={16} /> Try a GPS sample
          </summary>
          <p>
            Simulated Kochi pins for testing.{' '}
            <a href="/gps-samples/credits.txt" target="_blank" rel="noreferrer">
              Media credits
            </a>
          </p>
          <div>
            {samples.map(([label, name]) => (
              <button
                key={name}
                type="button"
                disabled={loading}
                className="btn secondary compact"
                onClick={() => sample(name)}
              >
                {label}
              </button>
            ))}
          </div>
        </details>
      )}
      {video && (
        <>
          <video
            ref={player}
            controls
            playsInline
            muted
            preload="auto"
            src={video}
            onError={() => {
              setPlaybackError(true)
              setError('Choose a video your browser supports.')
            }}
          />
          {!playbackError && (
            <button
              className="btn secondary compact"
              type="button"
              onClick={() => capture(player.current)}
            >
              <ScanLine />
              Use this frame
            </button>
          )}
        </>
      )}
      {source && (
        <>
          <canvas aria-label="Click to mask private details" ref={canvas} onClick={mask} />
          <small>
            Tap the image to cover faces, plates or personal details. Only this preview is
            submitted.
          </small>
          {quality && <p className="notice warn">{quality}</p>}
          {marks.length > 0 && (
            <button
              className="text"
              type="button"
              onClick={() => {
                const list = marks.slice(0, -1)
                setMarks(list)
                draw(list)
              }}
            >
              <Undo2 size={15} />
              Undo mask
            </button>
          )}
        </>
      )}
      {(source || video || value) && (
        <button type="button" className="text danger" onClick={remove}>
          <Trash2 size={15} />
          Remove
        </button>
      )}
      <ErrorLine error={error} />
    </div>
  )
}
