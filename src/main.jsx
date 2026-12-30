import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  UserRound,
  Landmark,
  ShieldCheck,
  Menu,
  X,
  LogOut,
  ChevronDown,
  Clock3,
  RefreshCw,
  CircleCheck,
  Eye,
  EyeOff,
  Bell,
  ExternalLink,
} from 'lucide-react'
import '@fontsource-variable/inter'
import '@fontsource-variable/manrope'
import { api, Brand, Modal, Busy, ErrorLine, useTask, when, Status, changes } from './ui'
import Home from './Home'
import Workspace from './Workspace'
import { ReportDetails } from './Reports'
import { ReportForm } from './QuickReport'
import './style.css'

const roles = {
  resident: ['Resident', UserRound],
  municipality: ['Municipality', Landmark],
  admin: ['Admin', ShieldCheck],
}
function Auth({ initial, onClose, done, needsResident }) {
  const [mode, setMode] = useState(initial.mode),
    [role, setRole] = useState(initial.role || 'resident'),
    [show, setShow] = useState(false)
  const { busy, run, error, setError } = useTask()
  const signup = mode === 'signup'
  function submit(e) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.target))
    run(async () => {
      const user = await api(mode, { ...data, role })
      await done(user)
    })
  }
  return (
    <Modal title={signup ? 'Create your account' : 'Sign in to CivicLens'} onClose={onClose}>
      <p className="muted">
        {needsResident
          ? 'Use a resident account to report or upvote an issue.'
          : signup
            ? 'Choose the account you need.'
            : 'Choose your portal to continue.'}
      </p>
      <div className="role-tabs">
        {Object.entries(roles)
          .filter(([k]) => !(signup && k === 'admin'))
          .map(([key, [name, Icon]]) => (
            <button
              key={key}
              className={role === key ? 'active' : ''}
              onClick={() => {
                setRole(key)
                setError('')
              }}
            >
              <Icon />
              {name}
            </button>
          ))}
      </div>
      {role === 'municipality' && (
        <p className="notice">
          Municipality access requires administrator approval.{' '}
          {signup ? 'You can check the result here after signing up.' : ''}
        </p>
      )}
      {role === 'admin' && (
        <p className="notice">Use the administrator credentials issued during setup.</p>
      )}
      <form className="stack" onSubmit={submit}>
        {signup && (
          <label>
            Full name
            <input
              name="name"
              required
              minLength={2}
              maxLength={80}
              autoComplete="name"
              placeholder="Your name"
            />
          </label>
        )}
        {signup && role === 'municipality' && (
          <label>
            Municipality or department
            <input
              name="organization"
              required
              minLength={3}
              maxLength={120}
              placeholder="Municipal office name"
            />
          </label>
        )}
        <label>
          Email address
          <input
            name="email"
            type="email"
            required
            autoComplete="username"
            placeholder="you@example.com"
          />
        </label>
        <label>
          Password
          <span className="password">
            <input
              name="password"
              type={show ? 'text' : 'password'}
              minLength={8}
              maxLength={128}
              required
              autoComplete={signup ? 'new-password' : 'current-password'}
              placeholder={signup ? 'At least 8 characters' : 'Your password'}
            />
            <button
              type="button"
              onClick={() => setShow(!show)}
              aria-label={show ? 'Hide password' : 'Show password'}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </span>
        </label>
        <ErrorLine error={error} />
        <button className="btn primary" disabled={busy}>
          {busy ? <Busy /> : null}
          {signup ? (role === 'municipality' ? 'Request access' : 'Create account') : 'Sign in'}
          <ArrowRight />
        </button>
      </form>
      {role !== 'admin' && (
        <p className="switch">
          {signup ? 'Already registered?' : 'New to CivicLens?'}{' '}
          <button
            className="text"
            onClick={() => {
              setMode(signup ? 'signin' : 'signup')
              setError('')
            }}
          >
            {signup ? 'Sign in' : 'Sign up'}
          </button>
        </p>
      )}
    </Modal>
  )
}

function Updates({ data, open }) {
  const { user, updates = [] } = data
  const key = 'civic-read-' + user.id
  const [shown, setShown] = useState(false)
  const [read, setRead] = useState(() => {
    try {
      return Number(localStorage.getItem(key))
    } catch {
      return 0
    }
  })
  const newItems = updates.filter((u) => u.created > read)
  function show() {
    setShown(true)
    const last = updates[0]?.created || 0
    setRead(last)
    try {
      localStorage.setItem(key, String(last))
    } catch {}
  }
  return (
    <>
      <button
        className="updates-btn"
        onClick={show}
        title="Repair updates"
        aria-label={'Repair updates, ' + newItems.length + ' new'}
      >
        <Bell />
        {newItems.length > 0 && <i />}
      </button>
      {shown && (
        <Modal title="Repair updates" onClose={() => setShown(false)}>
          <p className="muted">Recent activity on reports you submitted or upvoted.</p>
          {!updates.length && <div className="notice">No repair updates yet.</div>}
          {updates.map((item) => (
            <button
              key={item.id}
              className="update-link"
              onClick={() => {
                setShown(false)
                open(item.report)
              }}
            >
              <span className="between">
                <Status value={item.status} />
                <small>{when(item.created)}</small>
              </span>
              <strong>{item.title}</strong>
              <small>{item.note}</small>
            </button>
          ))}
        </Modal>
      )}
    </>
  )
}

function App() {
  const [data, setData] = useState({ reports: [], user: null }),
    [modal, setModal] = useState(() =>
      location.hash === '#signin' ? { type: 'auth', mode: 'signin', role: 'resident' } : null,
    ),
    [page, setPage] = useState(location.hash.slice(1) || 'home')
  const [menu, setMenu] = useState(''),
    [toast, setToast] = useState(''),
    [offline, setOffline] = useState(false)
  const generation = useRef(0),
    timer = useRef()
  const { user, reports } = data
  const dashboard = ['portal', 'mine', 'route', 'access', 'rates', 'review'].includes(page)
  const pending = data.accounts?.filter((a) => a.access === 'pending').length || 0
  function notify(message) {
    clearTimeout(timer.current)
    setToast(message)
    timer.current = setTimeout(() => setToast(''), 4300)
  }
  async function refresh() {
    const n = ++generation.current
    try {
      const result = await api('state')
      if (generation.current === n) {
        setData(result)
        setOffline(false)
      }
      return result
    } catch {
      setOffline(true)
    }
  }
  useEffect(() => {
    if (location.hash === '#signin') {
      history.replaceState(null, '', location.pathname + location.search)
      setPage('home')
    }
    refresh()
    const sync = () => {
      if (!document.hidden) refresh()
    }
    const interval = setInterval(sync, 7000)
    changes?.addEventListener('message', sync)
    document.addEventListener('visibilitychange', sync)
    const change = () => {
      setPage(location.hash.slice(1) || 'home')
      setMenu('')
      setModal(null)
    }
    const escape = (e) => {
      if (e.key === 'Escape') setMenu('')
    }
    window.addEventListener('hashchange', change)
    window.addEventListener('focus', sync)
    window.addEventListener('keydown', escape)
    return () => {
      clearInterval(interval)
      changes?.removeEventListener('message', sync)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('hashchange', change)
      window.removeEventListener('focus', sync)
      window.removeEventListener('keydown', escape)
    }
  }, [])
  function scroll(destination) {
    const target = document.getElementById(destination)
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else window.scrollTo({ top: 0, behavior: 'instant' })
  }
  useEffect(() => {
    requestAnimationFrame(() => scroll(page))
  }, [page])
  function go(destination = 'home') {
    setMenu('')
    setModal(null)
    if (destination === page) scroll(destination)
    else location.hash = destination
  }
  function auth(mode = 'signin', role = 'resident', next) {
    setMenu('')
    setModal({ type: 'auth', mode, role, next })
  }
  async function done(account) {
    await refresh()
    if (modal.next && account.role === 'resident') {
      setModal(modal.next)
      return
    }
    go('portal')
  }
  async function logout() {
    try {
      await api('signout', {})
      await refresh()
      go()
      notify('Signed out.')
    } catch (e) {
      notify(e.message)
    }
  }
  function report(coords) {
    const next = { type: 'new', coords }
    if (!user) return auth('signin', 'resident', next)
    if (user.role !== 'resident') return notify('Sign in as a resident to submit a report.')
    setModal(next)
  }
  const open = (id) => setModal({ type: 'detail', id })
  const close = () => setModal(null)
  const nav =
    dashboard && user?.access === 'approved'
      ? {
          resident: [
            ['portal', 'Community map'],
            ['mine', 'My reports'],
          ],
          municipality: [
            ['portal', 'Work queue'],
            ['route', 'Route planner'],
            ['review', 'Submitted repairs'],
          ],
          admin: [
            ['portal', 'Overview'],
            ['access', 'Access requests' + (pending ? ' (' + pending + ')' : '')],
            ['review', 'Verify repairs'],
            ['rates', 'Rates'],
          ],
        }[user.role]
      : [
          ['home', 'Home'],
          ['map', 'Community map'],
          ['how', 'How it works'],
        ]
  const helpers = { data, open, report, auth, refresh, notify, go, page, close }
  const active = reports.find((r) => r.id === modal?.id)
  return (
    <>
      <header className="topbar">
        <div className="wrap nav-bar">
          <Brand onClick={() => go()} />
          <nav className={menu === 'mobile' ? 'shown' : ''}>
            {nav.map(([key, text]) => (
              <button key={key} onClick={() => go(key)} className={page === key ? 'current' : ''}>
                {text}
              </button>
            ))}
          </nav>
          {!user ? (
            <div className="nav-end">
              <button className="btn signin" onClick={() => auth()}>
                Sign in
              </button>
              <button className="btn primary" onClick={() => auth('signup')}>
                Sign up <ArrowRight />
              </button>
            </div>
          ) : (
            <div className="nav-end">
              {!dashboard && (
                <button className="btn primary dashboard-link" onClick={() => go('portal')}>
                  My dashboard
                </button>
              )}
              {user.role === 'resident' && <Updates key={user.id} data={data} open={open} />}
              <button
                className="profile"
                onClick={() => setMenu(menu === 'account' ? '' : 'account')}
              >
                <span>{user.name[0].toUpperCase()}</span>
                <div>
                  {user.name.split(' ')[0]}
                  <small>{roles[user.role][0]}</small>
                </div>
                <ChevronDown />
              </button>
              {menu === 'account' && (
                <div className="popover account">
                  <strong>{user.name}</strong>
                  <small>{user.email}</small>
                  <button onClick={() => go('portal')}>My dashboard</button>
                  <button onClick={() => go()}>Homepage</button>
                  <button
                    onClick={() => {
                      window.open('/#signin', '_blank', 'noopener,noreferrer')
                      setMenu('')
                    }}
                  >
                    <ExternalLink size={16} />
                    Open another account in a new tab
                  </button>
                  <button onClick={logout}>
                    <LogOut size={16} />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          )}
          <button
            aria-label="Open navigation"
            className="hamburger icon-btn"
            onClick={() => setMenu(menu === 'mobile' ? '' : 'mobile')}
          >
            {menu === 'mobile' ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      {menu && <button className="dismiss" aria-label="Close menu" onClick={() => setMenu('')} />}
      {offline && (
        <div className="offline">
          Connection lost. <button onClick={refresh}>Retry</button>
        </div>
      )}
      {dashboard ? (
        user ? (
          user.access === 'approved' ? (
            <Workspace key={user.id} {...helpers} />
          ) : (
            <div className="waiting panel">
              <Clock3 />
              <h2>
                {user.access === 'pending' ? 'Access request pending' : 'Access ' + user.access}
              </h2>
              <p>{user.organization}</p>
              <p className="muted">
                {user.access === 'pending'
                  ? 'An administrator needs to approve your municipality account. This page checks for updates automatically.'
                  : 'Contact your administrator about your request.'}
              </p>
              <button className="btn primary" onClick={refresh}>
                <RefreshCw />
                Check status
              </button>{' '}
              <button className="btn secondary" onClick={logout}>
                Sign out
              </button>
            </div>
          )
        ) : (
          <div className="waiting panel">
            <h2>Sign in to access your portal</h2>
            <button className="btn primary" onClick={() => auth()}>
              Sign in
            </button>
          </div>
        )
      ) : (
        <Home {...helpers} />
      )}
      {modal?.type === 'auth' && (
        <Auth initial={modal} onClose={close} done={done} needsResident={!!modal.next} />
      )}
      {modal?.type === 'new' && user?.role === 'resident' && (
        <ReportForm initial={modal.coords} {...helpers} />
      )}
      {active && (
        <ReportDetails
          key={active.id}
          report={active}
          user={user}
          {...{ close, refresh, auth, notify, reports, open }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <CircleCheck />
          {toast}
        </div>
      )}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
