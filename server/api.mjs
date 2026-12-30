import express from 'express'
import sharp from 'sharp'
import multer from 'multer'
import { prepareClip } from './clip.mjs'
import { scanFrames } from './scan.mjs'
import { localCheck, checkPlace } from './places.mjs'
import { digest, hashPassword, matches, token } from './db.mjs'
import {
  categories,
  impacts,
  contexts,
  isPoint,
  nearby,
  inQueue,
  point,
  reportTitles,
  facilityName,
  MAX_ISSUES,
  issueConflicts,
} from '../shared.mjs'
import { planRoute } from './route.mjs'
import { visionReady, screenPhoto, cosine } from './vision.mjs'

function check(valid, message, status = 400) {
  if (!valid) throw Object.assign(new Error(message), { http: status })
}
function field(text, min, max, label) {
  check(
    typeof text === 'string' && text.trim().length >= min && text.trim().length <= max,
    label + ' must be ' + min + '–' + max + ' characters.',
  )
  return text.trim()
}
function requireRole(role) {
  return (req, res, next) => {
    check(req.user, 'Sign in to continue.', 401)
    check(
      req.user.role === role && req.user.access === 'approved',
      'Access denied. Check your role and approval status.',
      403,
    )
    next()
  }
}
async function photo(image) {
  if (!image) return null
  check(
    typeof image === 'string' &&
      image.startsWith('data:image/jpeg;base64,') &&
      image.length < 3200000,
    'Choose a smaller JPEG image.',
  )
  try {
    const input = sharp(Buffer.from(image.split(',')[1], 'base64'), { limitInputPixels: 12000000 })
    const meta = await input.metadata()
    if (meta.format !== 'jpeg') throw new Error()
    return await input
      .rotate()
      .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer()
  } catch {
    check(false, 'This photo could not be processed.')
  }
}
const columns = 'id,name,email,role,access,organization,created'
export function createApi(db) {
  const { run, all, one, transaction, event } = db
  const api = express.Router()
  const resident = requireRole('resident'),
    staff = requireRole('municipality'),
    admin = requireRole('admin')
  const limits = new Map()
  api.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    if (req.method !== 'GET') {
      check(
        req.is('application/json') ||
          (['/reports', '/scan-clip'].includes(req.path) && req.is('multipart/form-data')),
        'Use JSON requests.',
        415,
      )
      check(
        !req.headers.origin || new URL(req.headers.origin).host === req.headers.host,
        'Origin mismatch.',
        403,
      )
      const now = Date.now(),
        key = req.ip + (req.path === '/route' ? '-route' : '-write')
      const recent = (limits.get(key) || []).filter((t) => t > now - 60000)
      check(
        recent.length < (req.path === '/route' ? 20 : 90),
        'Please wait a minute before trying again.',
        429,
      )
      limits.set(key, [...recent, now])
    }
    // Each tab selects its own HttpOnly cookie. The selector alone grants no access.
    const tab = req.get('X-Civic-Tab')
    check(!tab || /^[a-f0-9]{32}$/.test(tab), 'Invalid tab identifier.')
    req.cookieName = tab ? 'civic_' + tab : 'civic'
    const cookie = req.headers.cookie
      ?.split(/;\s*/)
      .find((item) => item.startsWith(req.cookieName + '='))
    req.sid = digest(cookie?.slice(req.cookieName.length + 1) || '')
    req.user = one(
      'SELECT ' +
        columns +
        ' FROM users WHERE id=(SELECT user FROM sessions WHERE id=? AND expires>?)',
      req.sid,
      Date.now(),
    )
    next()
  })
  api.use(express.json({ limit: '4mb' }))
  function issue(req, res, user) {
    run('DELETE FROM sessions WHERE id=? OR expires<?', req.sid, Date.now())
    const sid = token(),
      age = 7 * 86400000
    run('INSERT INTO sessions VALUES(?,?,?)', digest(sid), user.id, Date.now() + age)
    res.cookie(req.cookieName, sid, {
      httpOnly: true,
      sameSite: 'strict',
      secure: req.secure,
      path: '/',
      maxAge: age,
    })
    res.json(one('SELECT ' + columns + ' FROM users WHERE id=?', user.id))
  }
  api.post('/signup', async (req, res) => {
    const b = req.body
    check(
      ['resident', 'municipality'].includes(b.role),
      'Choose a resident or municipality account.',
    )
    const name = field(b.name, 2, 80, 'Name')
    const email = field(b.email, 5, 180, 'Email').toLowerCase()
    check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email.')
    const staff = b.role === 'municipality'
    const org = staff ? field(b.organization, 3, 120, 'Municipality') : ''
    check(
      typeof b.password === 'string' && b.password.length >= 8 && b.password.length <= 128,
      'Use 8–128 characters for your password.',
    )
    const hash = await hashPassword(b.password)
    check(
      !one('SELECT id FROM users WHERE email=?', email),
      'Email already registered. Try signing in.',
      409,
    )
    const result = run(
      'INSERT INTO users(name,email,password,role,organization,access,created) VALUES(?,?,?,?,?,?,?)',
      name,
      email,
      hash,
      b.role,
      org,
      staff ? 'pending' : 'approved',
      Date.now(),
    )
    issue(req, res, { id: result.lastInsertRowid })
  })
  api.post('/signin', async (req, res) => {
    const { email, password, role } = req.body
    check(
      typeof email === 'string' && typeof password === 'string' && password.length <= 128,
      'Invalid login.',
    )
    const user = one('SELECT * FROM users WHERE email=?', email.trim().toLowerCase())
    check(user && (await matches(password, user.password)), 'Incorrect email or password.', 401)
    check(!role || user.role === role, 'Choose the ' + user.role + ' portal for this account.', 403)
    issue(req, res, user)
  })
  api.post('/signout', (req, res) => {
    run('DELETE FROM sessions WHERE id=?', req.sid)
    res.clearCookie(req.cookieName, { path: '/' })
    res.json({ ok: true })
  })
  api.get('/state', (req, res) => {
    const user = req.user || null
    const reports = all(
      `SELECT r.id,title,description,r.category,lat,lng,place,impact,context,status,quantity,r.created,closed,sample,
      (cc.source IS NOT NULL OR EXISTS(SELECT 1 FROM clips WHERE report=r.id)) AS video,
      cc.source AS videoGroup, cc.seconds AS videoAt,
      (SELECT result FROM location_checks WHERE report=r.id) AS locationCheck,
      owner IS ? AND owner IS NOT NULL AS mine, baseVotes+(SELECT COUNT(*) FROM votes WHERE report=r.id) AS votes,
      EXISTS(SELECT 1 FROM votes WHERE user=? AND report=r.id) AS voted,
      (SELECT event FROM photos JOIN events e ON e.id=event WHERE e.report=r.id AND e.status='Reported' LIMIT 1) AS photo,
      rates.rate FROM reports r JOIN rates ON rates.category=r.category LEFT JOIN clip_cues cc ON cc.report=r.id ORDER BY r.created DESC,r.id DESC`,
      user?.id ?? null,
      user?.id ?? null,
    )
    for (const report of reports) {
      if (
        !report.mine &&
        !(user?.access === 'approved' && ['municipality', 'admin'].includes(user.role))
      ) {
        delete report.videoAt
        delete report.videoGroup
      }
      const result =
        localCheck(point(report)) || (report.locationCheck && JSON.parse(report.locationCheck))
      report.site = result?.site || null
      report.locationChecked = !!result?.checked
      delete report.locationCheck
    }
    const state = { user, reports, vision: visionReady() }
    if (user?.role === 'resident') {
      state.updates = all(
        `SELECT e.id,e.report,e.status,e.note,e.created,r.title
        FROM events e JOIN reports r ON r.id=e.report
        WHERE e.status!='Reported' AND (r.owner=? OR EXISTS(
          SELECT 1 FROM votes v WHERE v.report=r.id AND v.user=?))
        ORDER BY e.created DESC,e.id DESC LIMIT 30`,
        user.id,
        user.id,
      )
    }
    if (user?.role === 'admin') {
      state.accounts = all(
        'SELECT ' +
          columns +
          " FROM users WHERE role='municipality' ORDER BY access='pending' DESC, created DESC",
      )
      state.accessLog = all(
        'SELECT a.action,a.created,u.name,m.name AS reviewer FROM approvals a JOIN users u ON a.user=u.id JOIN users m ON a.admin=m.id ORDER BY a.id DESC LIMIT 25',
      )
      state.rates = all('SELECT * FROM rates')
    }
    res.json(state)
  })
  api.get('/reports/:id/events', (req, res) =>
    res.json(
      all(
        `SELECT e.id,e.status,note,e.created,p.event AS photo FROM events e
    LEFT JOIN photos p ON p.event=e.id WHERE e.report=? ORDER BY e.id DESC`,
        req.params.id,
      ),
    ),
  )
  api.get('/photos/:id', (req, res) => {
    const record = one('SELECT image FROM photos WHERE event=?', req.params.id)
    check(record, 'Image unavailable.', 404)
    res.type('image/webp').send(Buffer.from(record.image))
  })
  api.get('/reports/:id/clip', (req, res) => {
    const user = req.user
    check(user?.access === 'approved', 'Sign in to view this clip.', 403)
    const report = one('SELECT owner FROM reports WHERE id=?', req.params.id)
    check(
      report && (report.owner === user.id || ['admin', 'municipality'].includes(user.role)),
      'Restricted video.',
      403,
    )
    const clip = one(
      'SELECT video FROM clips WHERE report=COALESCE((SELECT source FROM clip_cues WHERE report=?),?)',
      req.params.id,
      req.params.id,
    )
    check(clip, 'Video unavailable.', 404)
    res.type('video/mp4').send(Buffer.from(clip.video))
  })
  api.post('/place', resident, async (req, res) => {
    check(isPoint(req.body.coords), 'Set a valid location.')
    res.json(await checkPlace(req.body.coords))
  })
  api.post('/accounts/:id', admin, (req, res) => {
    const access = req.body.access,
      id = req.params.id
    const u = one("SELECT access FROM users WHERE id=? AND role='municipality'", id)
    check(u, 'Municipality account not found.', 404)
    check(
      {
        approved: ['revoked'],
        pending: ['approved', 'rejected'],
        revoked: ['approved'],
        rejected: ['approved'],
      }[u.access].includes(access),
      'This request has already changed.',
      409,
    )
    transaction(() => {
      run('UPDATE users SET access=? WHERE id=?', access, id)
      run(
        'INSERT INTO approvals(user,admin,action,created) VALUES(?,?,?,?)',
        id,
        req.user.id,
        access,
        Date.now(),
      )
      if (access === 'revoked') run('DELETE FROM sessions WHERE user=?', id)
    })
    res.json({ ok: true })
  })
  api.post('/rates', admin, (req, res) => {
    const { category, rate } = req.body
    check(
      Object.hasOwn(categories, category) && Number.isFinite(rate) && rate > 0 && rate <= 1000000,
      'Choose a category and a positive rate up to ₹10,00,000.',
    )
    run('UPDATE rates SET rate=? WHERE category=?', rate, category)
    res.json({ ok: true })
  })
  let screening = false
  api.post('/screen', resident, async (req, res) => {
    check(visionReady(), 'Local photo checks are not installed.', 503)
    check(!screening, 'A photo is already being checked. Please try again.', 429)
    screening = true
    try {
      const image = await photo(req.body.image)
      check(image, 'Add a photo to check.')
      const { category, vector } = await screenPhoto(image)
      let match = null
      if (isPoint(req.body.coords)) {
        const active = all(
          "SELECT id,lat,lng,category FROM reports WHERE category=? AND status!='Resolved' ORDER BY id DESC",
          category,
        )
        const possible = nearby(active, req.body.coords, category).slice(0, 4)
        let best = 0.91
        for (const report of possible) {
          const original = one(
            "SELECT image FROM photos JOIN events ON event=events.id WHERE report=? AND status='Reported'",
            report.id,
          )
          if (!original) continue
          const score = cosine(vector, (await screenPhoto(original.image)).vector)
          if (score > best) {
            match = report.id
            best = score
          }
        }
      }
      res.json({ category, match })
    } finally {
      screening = false
    }
  })
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: 1, fields: 1, fieldSize: 12000, fileSize: 40 * 1024 * 1024 },
  }).single('clip')
  // A private preview lives only in local memory. Never persist a clip until
  // the resident approves the complete batch. Use a single clip for every cue.
  const previews = new Map()
  let scanning = false
  api.post('/scan-clip', resident, upload, async (req, res) => {
    check(req.file, 'Choose a video.')
    check(!scanning, 'Another video is being checked. Please retry in a moment.', 429)
    scanning = true
    try {
      const { video, frames, duration } = await prepareClip(req.file.buffer, true)
      const scan = await scanFrames(frames)
      if (res.destroyed) return
      const key = token()
      if (previews.size >= 8) previews.delete(previews.keys().next().value)
      previews.set(key, { sid: req.sid, video, duration })
      setTimeout(() => previews.delete(key), 15 * 60 * 1000).unref()
      res.json({ key, duration, ...scan })
    } finally {
      scanning = false
    }
  })
  api.post('/discard-clip', resident, (req, res) => {
    const key = req.body?.key
    if (previews.get(key)?.sid === req.sid) previews.delete(key)
    res.json({ ok: true })
  })

  function insertTicket(user, details, location, image = null) {
    const { category, coords, impact, context, description } = details
    const place =
      details.place ||
      (location.site?.name
        ? 'Near ' + facilityName(location.site)
        : coords.map((v) => v.toFixed(5)).join(', '))
    const id = run(
      `INSERT INTO reports(owner,title,description,category,lat,lng,place,impact,context,status,created)
       VALUES(?,?,?,?,?,?,?,?,?,'Reported',?)`,
      user,
      details.title || reportTitles[category],
      description,
      category,
      ...coords,
      place,
      impact,
      context,
      Date.now(),
    ).lastInsertRowid
    run('INSERT INTO location_checks VALUES(?,?)', id, JSON.stringify(location))
    event(id, 'Reported', 'Report received', user, image)
    return id
  }
  async function submitVideo(req, res) {
    const { clipKey, issues } = req.body
    const preview = previews.get(clipKey)
    check(
      preview && preview.sid === req.sid,
      'Your private preview expired. Scan the video again.',
      410,
    )
    check(
      Array.isArray(issues) && issues.length >= 1 && issues.length <= MAX_ISSUES,
      'Choose 1–12 issues.',
    )
    const tickets = issues.map((issue, index) => {
      check(
        isPoint(issue?.coords) &&
          typeof issue.category === 'string' &&
          Object.hasOwn(categories, issue.category),
        'Check the pin and category for issue ' + (index + 1) + '.',
      )
      check(
        Number.isFinite(issue.at) && issue.at >= 0 && issue.at < preview.duration,
        'Choose a moment inside the saved clip.',
      )
      return {
        at: issue.at,
        coords: issue.coords,
        category: issue.category,
        distinct: issue.distinct === true,
        description: field(issue.description ?? '', 0, 800, 'Description'),
        impact: 'Moderate',
        context: 'Local street',
      }
    })
    const locations = await Promise.all(tickets.map((t) => checkPlace(t.coords)))
    check(
      previews.get(clipKey) === preview,
      'Preview expired or already submitted. Check My reports.',
      410,
    )
    const conflicts = issueConflicts(
      tickets,
      all("SELECT id,lat,lng,category FROM reports WHERE status!='Resolved'"),
    )
    const index = conflicts.findIndex((c, i) => c.length && !tickets[i].distinct)
    if (index !== -1)
      return res.status(409).json({
        index,
        error: 'Check issue ' + (index + 1) + ' for nearby duplicates. No reports were created.',
      })
    const ids = transaction(() => {
      const ids = tickets.map((t, i) => insertTicket(req.user.id, t, locations[i]))
      run('INSERT INTO clips VALUES(?,?)', ids[0], preview.video)
      ids.forEach((id, i) => run('INSERT INTO clip_cues VALUES(?,?,?)', id, ids[0], tickets[i].at))
      return ids
    })
    previews.delete(clipKey)
    res.json({ id: ids[0], ids })
  }
  api.post('/reports', resident, upload, async (req, res) => {
    let b = req.body
    if (req.is('application/json') && (b?.clipKey || b?.issues)) return submitVideo(req, res)
    if (req.is('multipart/form-data')) {
      check(req.file && typeof b?.report === 'string', 'Add a video and report location.')
      try {
        b = JSON.parse(b.report)
      } catch {
        check(false, 'Invalid report details.')
      }
    }
    check(b && typeof b === 'object', 'Invalid report.')
    check(isPoint(b.coords), 'Set a valid location.')
    const impact = b.impact ?? 'Moderate'
    const context = b.context === 'Busy road' ? 'Busy road' : 'Local street'
    const description = field(b.description || '', 0, 800, 'Description')
    const customTitle = field(b.title || '', 0, 100, 'Title')
    const landmark = field(b.place || '', 0, 140, 'Location')
    const image = await photo(b.image)
    check(
      image || req.file || customTitle.length >= 4 || description.length >= 4,
      'Add a photo, a video or a short description.',
    )
    const clip = req.file ? await prepareClip(req.file.buffer) : null
    let category = b.category
    if (!category && (image || clip) && visionReady()) {
      try {
        category = (await screenPhoto(clip?.frame || image)).category
      } catch {
        category = 'Other'
      }
    }
    category ||= 'Other'
    check(
      typeof category === 'string' &&
        Object.hasOwn(categories, category) &&
        typeof impact === 'string' &&
        Object.hasOwn(impacts, impact),
      'Check the category and impact.',
    )
    const location = await checkPlace(b.coords)
    const matches = nearby(
      all(
        "SELECT id,lat,lng,category FROM reports WHERE category=? AND status!='Resolved'",
        category,
      ),
      b.coords,
      category,
    )
    if (matches.length && b.distinct !== true)
      return res.status(409).json({
        category,
        error: 'A similar issue was just reported nearby. Review it before continuing.',
      })
    const id = transaction(() => {
      const id = insertTicket(
        req.user.id,
        {
          category,
          coords: b.coords,
          description,
          impact,
          context,
          title: customTitle,
          place: landmark,
        },
        location,
        clip ? null : image,
      )
      if (clip) run('INSERT INTO clips VALUES(?,?)', id, clip.video)
      return id
    })
    res.json({ id })
  })
  api.post('/reports/:id/vote', resident, (req, res) => {
    const id = req.params.id
    check(
      one("SELECT 1 FROM reports WHERE id=? AND status!='Resolved'", id),
      'This report is closed or unavailable.',
      409,
    )
    if (req.body.vote === true) run('INSERT OR IGNORE INTO votes VALUES(?,?)', req.user.id, id)
    else run('DELETE FROM votes WHERE user=? AND report=?', req.user.id, id)
    res.json({ ok: true })
  })
  api.post('/reports/:id/status', async (req, res) => {
    const { status, quantity, note } = req.body
    const id = req.params.id
    const reviewer = req.user?.role === 'admin'
    check(
      req.user?.access === 'approved' && (reviewer || req.user.role === 'municipality'),
      'Staff access required.',
      403,
    )
    const message = field(note || '', 0, 400, 'Note')
    const image = status === 'In review' ? await photo(req.body.image) : null
    const report = one('SELECT * FROM reports WHERE id=?', id)
    check(report, 'Report not found.', 404)
    if (reviewer) {
      check(
        report.status === 'In review' && ['Resolved', 'In progress'].includes(status),
        'Only submitted repairs can be reviewed.',
        409,
      )
      check(status === 'Resolved' || message, 'Describe what the crew needs to fix.')
    } else {
      check(
        (report.status === 'Reported' && status === 'In progress') ||
          (report.status === 'In progress' && status === 'In review'),
        'Start the repair before submitting it for review.',
        409,
      )
      check(status !== 'In review' || image, 'Add an after photo for verification.')
      check(
        status !== 'In review' ||
          !one(
            'SELECT 1 FROM events e JOIN photos p ON p.event=e.id WHERE e.report=? AND p.image=?',
            id,
            image,
          ),
        'Please use a new photo of the repair.',
      )
      check(
        Number.isFinite(quantity) && quantity > 0 && quantity <= 100000,
        'Enter a valid work quantity.',
      )
    }
    transaction(() => {
      run(
        'UPDATE reports SET status=?,quantity=?,closed=? WHERE id=?',
        status,
        reviewer ? report.quantity : quantity,
        status === 'Resolved' ? Date.now() : null,
        id,
      )
      event(
        id,
        status,
        message ||
          {
            'In progress': 'Crew assigned',
            'In review': 'Repair submitted for verification',
            Resolved: 'Repair verified',
          }[status],
        req.user.id,
        image,
      )
    })
    res.json({ ok: true })
  })
  api.post('/route', staff, async (req, res) => {
    const { ids, start, roundTrip } = req.body
    check(
      isPoint(start) &&
        Array.isArray(ids) &&
        ids.length >= 1 &&
        ids.length <= 12 &&
        ids.every(Number.isSafeInteger) &&
        new Set(ids).size === ids.length,
      'Choose a starting point and 1–12 distinct reports.',
    )
    const reports = ids.map((id) => one('SELECT id,lat,lng,status FROM reports WHERE id=?', id))
    check(
      reports.every((r) => r && inQueue(r)),
      'Choose active repairs only.',
      409,
    )
    res.json(await planRoute(start, reports, roundTrip === true))
  })
  api.use((req, res) => res.status(404).json({ error: 'Unknown request.' }))
  api.use((error, req, res, next) => {
    if (error instanceof multer.MulterError)
      return res.status(400).json({ error: 'Choose one video up to 40 MB.' })
    const status = error.http || error.status || 500
    if (status >= 500) console.error(error)
    res.status(status).json({
      error: error.http
        ? error.message
        : status === 413
          ? 'Photo is too large.'
          : status === 400
            ? 'Invalid request.'
            : 'Unable to complete this request.',
    })
  })
  return api
}
