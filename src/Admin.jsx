import React, { useState } from 'react'
import { Check, ShieldOff, Save, X } from 'lucide-react'
import { categories } from '../shared.mjs'
import { api, when, ErrorLine, useTask, Empty, Modal, money } from './ui'

export function Access({ data: { accounts, accessLog }, refresh, notify }) {
  const [decision, setDecision] = useState(null)
  const { error, busy, run, setError } = useTask()
  function change(account, action, access) {
    setDecision({ account, action, access })
    setError('')
  }
  function confirm() {
    run(async () => {
      await api('accounts/' + decision.account.id, { access: decision.access })
      await refresh()
      notify('Municipality access ' + decision.access + '.')
      setDecision(null)
    })
  }
  return (
    <div className="admin-grid">
      <div className="panel admin-list">
        <h3>Municipality accounts</h3>
        {!accounts.length && <Empty>No requests yet.</Empty>}
        {accounts.map((a) => (
          <div className="account-row" key={a.id}>
            <div>
              <strong>{a.name}</strong> <span className={'status ' + a.access}>{a.access}</span>
              <p>{a.organization}</p>
              <small>
                {a.email} · {when(a.created)}
              </small>
            </div>
            <div className="actions">
              {a.access === 'pending' && (
                <button
                  className="btn secondary compact"
                  onClick={() => change(a, 'Reject', 'rejected')}
                >
                  <X />
                  Reject
                </button>
              )}
              {a.access !== 'approved' ? (
                <button
                  className="btn primary compact"
                  onClick={() => change(a, 'Approve', 'approved')}
                >
                  <Check />
                  Approve
                </button>
              ) : (
                <button
                  className="btn secondary compact danger"
                  onClick={() => change(a, 'Revoke', 'revoked')}
                >
                  <ShieldOff />
                  Revoke
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="panel admin-list">
        <h3>Access history</h3>
        <div className="history">
          {accessLog.map((a, i) => (
            <div key={i}>
              <strong>
                {a.name} · {a.action}
              </strong>
              <small>
                {a.reviewer} · {when(a.created)}
              </small>
            </div>
          ))}
        </div>
        {!accessLog.length && <small>No decisions yet.</small>}
      </div>
      {decision && (
        <Modal title={decision.action + ' municipality access?'} onClose={() => setDecision(null)}>
          <p>
            {decision.account.name} · {decision.account.organization}
          </p>
          <p className="muted">{decision.account.email}</p>
          <p className="notice">
            {decision.access === 'approved'
              ? 'Confirm you have checked this applicant’s identity and office. They will be able to manage reports and route crews across this installation.'
              : decision.access === 'revoked'
                ? 'This signs them out immediately and blocks the municipality portal.'
                : 'This applicant will see a rejected status.'}
          </p>
          <ErrorLine error={error} />
          <div className="actions">
            <button className="btn primary" onClick={confirm} disabled={busy}>
              {decision.action} access
            </button>
            <button className="btn secondary" onClick={() => setDecision(null)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
function Rate({ entry, refresh, notify }) {
  const { category, rate } = entry,
    { department, unit } = categories[category]
  const { busy, error, run } = useTask()
  function save(e) {
    e.preventDefault()
    const value = Number(new FormData(e.target).get('rate'))
    run(async () => {
      await api('rates', { category, rate: value })
      await refresh()
      notify('Rate saved.')
    })
  }
  return (
    <form className="account-row" onSubmit={save}>
      <div>
        <strong>{category}</strong>
        <small>
          {department} · {money(rate)} per {unit}
        </small>
      </div>
      <div className="actions">
        <input
          name="rate"
          aria-label={category + ' rate'}
          type="number"
          min="1"
          max="1000000"
          required
          defaultValue={rate}
        />
        <button className="btn secondary compact" disabled={busy}>
          <Save /> Save
        </button>
      </div>
      <ErrorLine error={error} />
    </form>
  )
}
export function Rates({ data: { rates }, refresh, notify }) {
  return (
    <div className="panel admin-list">
      <h3>Unit prices in Indian rupees</h3>
      <p className="muted">
        Default prices are illustrative. Set local rates to calculate estimates from the crew’s work
        quantity. Changes affect all estimates, including closed reports.
      </p>
      {rates.map((r) => (
        <Rate key={r.category + r.rate} entry={r} refresh={refresh} notify={notify} />
      ))}
    </div>
  )
}
