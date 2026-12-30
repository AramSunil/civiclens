import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { statuses, categories } from '../shared.mjs'
import examples from './seed.mjs'

const derive = promisify(scrypt)
export const token = () => randomBytes(32).toString('hex')
export const digest = (s) => createHash('sha256').update(s).digest('hex')
export async function hashPassword(password, salt = token()) {
  return salt + '.' + (await derive(password, salt, 64)).toString('hex')
}
export async function matches(password, stored) {
  const candidate = await hashPassword(password, stored.split('.')[0])
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(stored))
}
export async function openStore(dir, seed = true) {
  mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, 'civic.sqlite'))
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL, role TEXT NOT NULL, access TEXT NOT NULL, organization TEXT, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(
      id TEXT PRIMARY KEY, user INTEGER REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS approvals(
      id INTEGER PRIMARY KEY, user INTEGER REFERENCES users(id), admin INTEGER REFERENCES users(id),
      action TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS reports(
      id INTEGER PRIMARY KEY, owner INTEGER REFERENCES users(id), title TEXT, description TEXT, category TEXT,
      lat REAL, lng REAL, place TEXT, impact TEXT, context TEXT, status TEXT, quantity REAL DEFAULT 1,
      created INTEGER, closed INTEGER, baseVotes INTEGER DEFAULT 0, sample INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS votes(
      user INTEGER REFERENCES users(id), report INTEGER REFERENCES reports(id), PRIMARY KEY(user,report));
    CREATE TABLE IF NOT EXISTS events(
      id INTEGER PRIMARY KEY, report INTEGER REFERENCES reports(id), status TEXT, note TEXT,
      actor INTEGER REFERENCES users(id), created INTEGER);
    CREATE TABLE IF NOT EXISTS photos(
      event INTEGER PRIMARY KEY REFERENCES events(id), image BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS clips(
      report INTEGER PRIMARY KEY REFERENCES reports(id), video BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS clip_cues(
      report INTEGER PRIMARY KEY REFERENCES reports(id), source INTEGER NOT NULL REFERENCES clips(report),
      seconds REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS location_checks(
      report INTEGER PRIMARY KEY REFERENCES reports(id), result TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS rates(category TEXT PRIMARY KEY, rate REAL NOT NULL);
    CREATE INDEX IF NOT EXISTS events_report ON events(report);
    CREATE INDEX IF NOT EXISTS votes_report ON votes(report);
  `)
  const run = (query, ...values) => db.prepare(query).run(...values)
  const one = (query, ...values) => db.prepare(query).get(...values)
  const all = (query, ...values) => db.prepare(query).all(...values)
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      db.exec('COMMIT')
      return value
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  function event(id, status, note, user, image, created = Date.now()) {
    const record = run(
      'INSERT INTO events(report,status,note,actor,created) VALUES(?,?,?,?,?)',
      id,
      status,
      note,
      user,
      created,
    )
    if (image) run('INSERT INTO photos VALUES(?,?)', record.lastInsertRowid, image)
  }
  for (const [name, { rate }] of Object.entries(categories))
    run('INSERT OR IGNORE INTO rates VALUES(?,?)', name, rate)
  const credentials = {}
  if (!one("SELECT 1 FROM users WHERE role='admin'")) {
    const accounts = [['admin', 'City Administrator', 'approved', '']]
    if (seed)
      accounts.push(
        ['resident', 'Anjali Menon', 'approved', ''],
        ['municipality', 'Arun Kumar', 'approved', 'Kochi Municipal Corporation'],
        ['municipality', 'Meera Thomas', 'pending', 'Kochi Public Works'],
      )
    for (const [role, name, access, org] of accounts) {
      const key = access === 'pending' ? 'pending' : role
      const email = role === 'admin' ? 'admin@gmail.com' : key + '@civiclens.test'
      const password =
        role === 'admin'
          ? process.env.CIVICLENS_ADMIN_PASSWORD || 'admin123'
          : randomBytes(12).toString('base64url')
      credentials[key] = {
        name,
        email,
        password,
        hash: await hashPassword(password),
        role,
        org,
        access,
      }
    }
    transaction(() => {
      for (const a of Object.values(credentials)) {
        a.id = run(
          'INSERT INTO users(name,email,password,role,organization,access,created) VALUES(?,?,?,?,?,?,?)',
          a.name,
          a.email,
          a.hash,
          a.role,
          a.org,
          a.access,
          Date.now() - 86400000,
        ).lastInsertRowid
      }
      if (seed) {
        const { municipality, admin, resident } = credentials
        run(
          'INSERT INTO approvals(user,admin,action,created) VALUES(?,?,?,?)',
          municipality.id,
          admin.id,
          'approved',
          Date.now() - 86400000,
        )
        examples.forEach(([category, title, place, lat, lng, state, impact, votes, age], i) => {
          const created = Math.round(Date.now() - age * 3600000),
            owner = i % 5 === 0 ? resident.id : null
          const id = 1024 - i
          run(
            `INSERT INTO reports(id,owner,title,description,category,lat,lng,place,impact,context,status,created,closed,baseVotes,sample)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`,
            id,
            owner,
            title,
            title + ' at ' + place + '.',
            category,
            lat,
            lng,
            place,
            impact,
            i % 2 ? 'Local street' : 'Busy road',
            statuses[state],
            created,
            state === 3 ? created + Math.floor((age * 3600000 * 3) / 4) : null,
            votes,
          )
          for (let s = 0; s <= state; s++)
            event(
              id,
              statuses[s],
              [
                'Report received',
                'Crew assigned',
                'Work completed. Awaiting inspection.',
                'Repair verified',
              ][s],
              s === 0 ? owner : s === 3 ? admin.id : municipality.id,
              null,
              created + Math.floor((age * 3600000 * s) / 4),
            )
        })
      }
      const lines = Object.entries(credentials).map(([key, a]) =>
        [key.toUpperCase(), a.email, a.password].join('  |  '),
      )
      writeFileSync(
        join(dir, 'local-accounts.txt'),
        [
          'CivicLens local accounts. Keep this file private.',
          'Role  |  Email  |  Password',
          '',
          ...lines,
        ].join('\n'),
        { mode: 0o600 },
      )
    })
  }
  return { run, all, one, transaction, event, credentials, close: () => db.close() }
}
