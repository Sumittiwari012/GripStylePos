import React, { useState, useEffect } from 'react';
import SetPettyCash from './SetPettyCash';
import { confirmCashAmount } from './CashAmountDialog';

const API_BASE_URL = 'https://gripstyleapi.runasp.net';

// yyyy-MM-dd, required format for <input type="date">
const todayIso = () => new Date().toLocaleDateString('en-CA');

// createdDate comes from the server as "2026-11-08T14:32:10..." (IST).
// Take the date part as-is so the browser's timezone can never shift the day.

const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const fmtDate = (d) => new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDateTime = (d) => `${fmtDate(d)}, ${fmtTime(d)}`;
const money = (n) => `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ───────────── small presentational pieces ───────────── */

function StatusPill({ accepted }) {
  return accepted ? (
    <span className="adm-pill adm-pill--ok">Accepted</span>
  ) : (
    <span className="adm-pill adm-pill--wait">Pending</span>
  );
}

// Settlement: null = pending, true = accepted, false = denied
function SettlementPill({ accepted }) {
  if (accepted === false) return <span className="adm-pill adm-pill--bad">Denied</span>;
  return <StatusPill accepted={accepted} />;
}

function Notice({ kind, children }) {
  if (!children) return null;
  return (
    <p className={`adm-notice adm-notice--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}

function Empty({ children }) {
  return <p className="adm-empty">{children}</p>;
}

// Cash sales of each shift, invoice by invoice
function CashTransactions({ shifts, defaultOpen = false }) {
  const count = shifts.reduce((n, s) => n + (s.cashTransactions?.length || 0), 0);
  const total = shifts.reduce((n, s) => n + Number(s.cashAmount || 0), 0);

  return (
    <details className="adm-txn" open={defaultOpen}>
      <summary>
        Cash transactions: {count} · {money(total)}
      </summary>
      <div className="adm-txn__body">
        {shifts.map((s) => (
          <div key={s.id}>
            {shifts.length > 1 && (
              <p className="adm-txn__shift">
                {s.userName ?? 'User'} · {s.loginTime ? fmtDateTime(s.loginTime) : 'Session not found'} · {money(s.cashAmount)}
              </p>
            )}
            {!s.cashTransactions?.length ? (
              <p className="adm-txn__none">
                {s.loginTime ? 'No cash sales in this shift.' : 'Unavailable'}
              </p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Time</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {s.cashTransactions.map((t, i) => (
                    <tr key={`${t.invoiceNumber}-${i}`}>
                      <td>{t.invoiceNumber}</td>
                      <td>{t.time ? fmtDateTime(t.time) : '—'}</td>
                      <td>{money(t.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}

/* ───────────── page ───────────── */

function Admin() {
  const [settlements, setSettlements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [decidingId, setDecidingId] = useState(null);
  const [comments, setComments] = useState({}); // request id -> text
  const [audited, setAudited] = useState({}); // request id -> amount counted by the auditor

  // Cash and petty cash arrive with each request, totalled for that login session
  const renderMoney = (s, amount, count, one, many) => {
    if (!s.loginTime) return <span className="adm-muted">Unavailable</span>;
    return (
      <span className="adm-cash">
        <span className="adm-cash__amount">{money(amount)}</span>
        <span className="adm-cash__count">{count} {count === 1 ? one : many}</span>
      </span>
    );
  };
  const renderPetty = (s) => renderMoney(s, s.pettyAmount, s.pettyCount, 'entry', 'entries');

  const sessionText = (s) => (s.loginTime
    ? `Login ${fmtDateTime(s.loginTime)} · Logout ${s.logoutTime ? fmtDateTime(s.logoutTime) : 'not yet'}`
    : 'Session not found');

  const fetchPending = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/SettlementRequest/pending`);
      const data = await response.json();

      if (!response.ok) {
        setError(data.message || 'Could not load settlements.');
        return;
      }

      setSettlements(data);
    } catch (err) {
      console.error('Fetch pending settlements error:', err);
      setError('Could not reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPending();
  }, []);

  const handleDecision = async (id, accepted) => {
    if (!(Number(audited[id]) >= 0)) {
      setError('Enter a valid amount.');
      return;
    }
    const sure = await confirmCashAmount(audited[id], accepted ? 'Yes, accept' : 'Yes, deny');
    if (sure === null) return;

    setDecidingId(id);
    setError('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/SettlementRequest/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, accepted, comment: comments[id] || '', auditedAmount: Number(audited[id]) })
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.message || 'Could not save the decision.');
        return;
      }

      // Remove it from the pending list and refresh the history
      fetchPending();
      fetchSettlementRange();
    } catch (err) {
      console.error('Settlement decision error:', err);
      setError('Could not reach the server. Please try again.');
    } finally {
      setDecidingId(null);
    }
  };

  // ---- Settlement by date range state ----
  const [settlementRangeStart, setSettlementRangeStart] = useState(todayIso());
  const [settlementRangeEnd, setSettlementRangeEnd] = useState(todayIso());
  const [settlementRangeResults, setSettlementRangeResults] = useState([]);
  const [settlementRangeLoading, setSettlementRangeLoading] = useState(true);
  const [settlementRangeError, setSettlementRangeError] = useState('');

  const fetchSettlementRange = async () => {
    if (!settlementRangeStart || !settlementRangeEnd) {
      setSettlementRangeError('Please select both a start and end date.');
      return;
    }
    setSettlementRangeLoading(true);
    setSettlementRangeError('');
    try {
      const params = new URLSearchParams({
        startDate: settlementRangeStart,
        endDate: settlementRangeEnd
      });
      const response = await fetch(`${API_BASE_URL}/api/SettlementRequest/GetSettlementByDateRange?${params}`);
      const data = await response.json();

      if (!response.ok) {
        setSettlementRangeError(data.message || 'Could not load settlements for this range.');
        return;
      }

      setSettlementRangeResults(data);
    } catch (err) {
      console.error('Fetch settlement range error:', err);
      setSettlementRangeError('Could not reach the server. Please try again.');
    } finally {
      setSettlementRangeLoading(false);
    }
  };

  // Load today's settlements by default on mount
  useEffect(() => {
    fetchSettlementRange();
  }, []);

  // ---- Add Petty Cash state ----
  const [counters, setCounters] = useState([]);
  const [loadingCounters, setLoadingCounters] = useState(true);
  const [pettyCashError, setPettyCashError] = useState('');

  const fetchCounters = async () => {
    setLoadingCounters(true);
    setPettyCashError('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/PettyCash/counters`);
      const data = await response.json();

      if (!response.ok) {
        setPettyCashError(data.message || 'Could not load counters.');
        return;
      }

      setCounters(data);
    } catch (err) {
      console.error('Fetch counters error:', err);
      setPettyCashError('Could not reach the server. Please try again.');
    } finally {
      setLoadingCounters(false);
    }
  };

  useEffect(() => {
    fetchCounters();
  }, []);

  // ---- Petty cash by date range state ----
  const [pettyCashRangeStart, setPettyCashRangeStart] = useState(todayIso());
  const [pettyCashRangeEnd, setPettyCashRangeEnd] = useState(todayIso());
  const [pettyCashRangeResults, setPettyCashRangeResults] = useState([]);
  const [pettyCashRangeLoading, setPettyCashRangeLoading] = useState(true);
  const [pettyCashRangeError, setPettyCashRangeError] = useState('');

  const fetchPettyCashRange = async () => {
    if (!pettyCashRangeStart || !pettyCashRangeEnd) {
      setPettyCashRangeError('Please select both a start and end date.');
      return;
    }
    setPettyCashRangeLoading(true);
    setPettyCashRangeError('');
    try {
      const params = new URLSearchParams({
        fromDate: pettyCashRangeStart,
        toDate: pettyCashRangeEnd
      });
      const response = await fetch(`${API_BASE_URL}/api/PettyCash/GetPettyCash?${params}`);
      const data = await response.json();

      if (!response.ok) {
        setPettyCashRangeError(data.message || 'Could not load petty cash entries for this range.');
        return;
      }

      setPettyCashRangeResults(data);
    } catch (err) {
      console.error('Fetch petty cash range error:', err);
      setPettyCashRangeError('Could not reach the server. Please try again.');
    } finally {
      setPettyCashRangeLoading(false);
    }
  };

  // Load today's petty cash entries by default on mount
  useEffect(() => {
    fetchPettyCashRange();
  }, []);

  const counterName = (id) => counters.find((c) => Number(c.id) === Number(id))?.counterName;

  // Totals across the history range, counting each login session once
  const settlementSummary = (() => {
    const seen = new Set();
    const counterIds = new Set();
    let cash = 0;
    let petty = 0;
    let hasError = false;
    settlementRangeResults.forEach((s) => {
      if (seen.has(s.loginLogoutId)) return;
      seen.add(s.loginLogoutId);
      counterIds.add(s.counterId);
      if (!s.loginTime) {
        hasError = true;
        return;
      }
      cash += Number(s.cashAmount);
      petty += Number(s.pettyAmount);
    });
    return { cash, petty, total: cash + petty, counters: counterIds.size, isLoading: false, hasError };
  })();

  const pettyCashTotal = pettyCashRangeResults.reduce((sum, p) => sum + Number(p.pettyCash || 0), 0);

  return (
    <div className="adm">
      <style>{css}</style>

      {/* ───────────── Pending settlement requests ───────────── */}
      <section className="adm-panel" aria-labelledby="pending-title">
        <header className="adm-panel__head">
          <div>
            <h2 id="pending-title" className="adm-title">Settlement requests waiting for approval</h2>
            <p className="adm-sub">
              {loading
                ? 'Checking for requests…'
                : settlements.length === 0
                ? 'New requests will appear here.'
                : `${settlements.length} request${settlements.length === 1 ? '' : 's'} waiting`}
            </p>
          </div>
          <button className="adm-btn adm-btn--ghost" onClick={fetchPending} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </header>

        <Notice kind="error">{error}</Notice>

        {!loading && settlements.length === 0 && !error && (
          <Empty>Nothing to review right now. New requests show up here after a cashier logs out.</Empty>
        )}

        {settlements.length > 0 && (
          <ul className="adm-list">
            {Object.values(settlements.reduce((m, r) => ({ ...m, [r.counterId]: [...(m[r.counterId] || []), r] }), {})).map((list) => {
              const s = list[list.length - 1]; // latest request of this counter
              return (
              <li key={s.id} className="adm-request">
                <div className="adm-request__who">
                  <span className="adm-request__name">{s.counterName}</span>
                  <span className="adm-muted">Counter #{s.counterId} · requested {fmtDateTime(s.createdDate)}{s.userId != null && ` by ${s.userName ?? 'User'} (ID ${s.userId})`}</span>
                  <span className="adm-muted">{sessionText(s)}</span>
                </div>
                <span className="adm-comment adm-muted">
                  Covers {list.length} shift{list.length === 1 ? '' : 's'} since the last audit. Count all the set-aside cash, without petty cash.
                </span>
                {list.map((r) => (
                  <span key={r.id} className="adm-comment adm-strong">
                    {list.length > 1 && `${r.userName ?? 'User'}, ${r.loginTime ? fmtDateTime(r.loginTime) : 'session not found'}: `}
                    {r.countedAmount == null
                      ? 'No logout amount entered'
                      : `Amount entered at logout ${money(r.countedAmount)} · petty cash ${money(r.sessionPetty)} · set aside ${money(r.countedAmount - r.sessionPetty)} · difference ${money(r.countedAmount - r.sessionPetty - r.cashAmount)}`}
                  </span>
                ))}
                <CashTransactions shifts={list} defaultOpen />
                <div className="adm-request__decide">
                  <input className="adm-input" type="number" min="0" step="0.01" placeholder="Amount you counted"
                    aria-label={`Amount counted for ${s.counterName}`} value={audited[s.id] ?? ''}
                    onChange={(e) => setAudited((prev) => ({ ...prev, [s.id]: e.target.value }))} />
                  <input
                    className="adm-input"
                    type="text"
                    maxLength={500}
                    placeholder="Comment (optional)"
                    aria-label={`Comment for ${s.counterName}`}
                    value={comments[s.id] || ''}
                    onChange={(e) => setComments((prev) => ({ ...prev, [s.id]: e.target.value }))}
                  />
                  <button className="adm-btn adm-btn--primary" disabled={decidingId !== null || !audited[s.id]} onClick={() => handleDecision(s.id, true)}>
                    Accept
                  </button>
                  <button className="adm-btn adm-btn--ghost adm-btn--deny" disabled={decidingId !== null || !audited[s.id]} onClick={() => handleDecision(s.id, false)}>
                    Deny
                  </button>
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ───────────── Settlement history ───────────── */}
      <section className="adm-panel" aria-labelledby="history-title">
        <header className="adm-panel__head">
          <div>
            <h2 id="history-title" className="adm-title">Settlement history</h2>
            <p className="adm-sub">Petty cash is shown for each login session.</p>
          </div>
        </header>

        <div className="adm-filters">
          <label className="adm-field">
            <span className="adm-fieldlabel">From</span>
            <input
              className="adm-input"
              type="date"
              value={settlementRangeStart}
              onChange={(e) => setSettlementRangeStart(e.target.value)}
            />
          </label>
          <label className="adm-field">
            <span className="adm-fieldlabel">To</span>
            <input
              className="adm-input"
              type="date"
              value={settlementRangeEnd}
              onChange={(e) => setSettlementRangeEnd(e.target.value)}
            />
          </label>
          <button className="adm-btn adm-btn--primary" onClick={fetchSettlementRange} disabled={settlementRangeLoading}>
            {settlementRangeLoading ? 'Searching…' : 'Search'}
          </button>

          
        </div>

        <Notice kind="error">{settlementRangeError}</Notice>

        {!settlementRangeLoading && settlementRangeResults.length === 0 && !settlementRangeError && (
          <Empty>No settlement requests between these dates. Try a wider range.</Empty>
        )}

        {settlementRangeResults.length > 0 && (
          <div className="adm-table" role="table" aria-label="Settlement history">
            <div className="adm-tr adm-tr--head adm-tr--settle" role="row">
              <span role="columnheader">Counter</span>
              <span role="columnheader">Requested</span>
              <span role="columnheader" className="adm-right">Petty cash</span>
              <span role="columnheader" className="adm-right">Status</span>
            </div>
            {settlementRangeResults.map((s) => (
              <div key={s.id} className="adm-tr adm-tr--settle" role="row">
                <span role="cell" className="adm-strong">
                  {s.counterName} <span className="adm-muted">#{s.counterId}</span>
                </span>
                <span role="cell" className="adm-muted" data-label="Requested">{fmtDateTime(s.createdDate)}</span>
                <span role="cell" className="adm-right" data-label="Petty cash">{renderPetty(s)}</span>
                <span role="cell" className="adm-right" data-label="Status"><SettlementPill accepted={s.accepted} /></span>
                {s.userId != null && <span role="cell" className="adm-comment adm-muted">By: {s.userName ?? 'User'} (ID {s.userId})</span>}
                <span role="cell" className="adm-comment adm-muted">{sessionText(s)}</span>
                {s.countedAmount != null && (
                  <span role="cell" className="adm-comment adm-muted">
                    Cashier counted {money(s.countedAmount)} · set aside {money(s.countedAmount - s.sessionPetty)} · difference {money(s.countedAmount - s.sessionPetty - s.cashAmount)}
                    {s.cashAttempts > 0 && ` · wrong attempts: ${s.cashAttempts}`}
                  </span>
                )}
                {s.auditedAmount != null && (
                  <span role="cell" className="adm-comment">
                    Audit: counted {money(s.auditedAmount)} · expected {money(s.expectedAmount)} · difference {money(s.auditedAmount - s.expectedAmount)}
                  </span>
                )}
                {s.comment && <span role="cell" className="adm-comment adm-muted">Comment: {s.comment}</span>}
                <CashTransactions shifts={[s]} />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ───────────── Petty cash ───────────── */}
      <section className="adm-panel" aria-labelledby="petty-title">
        <header className="adm-panel__head">
          <div>
            <h2 id="petty-title" className="adm-title">Petty cash</h2>
            <p className="adm-sub">Give a counter its starting cash for the day.</p>
          </div>
        </header>

        <div className="adm-split">
          {/* Add form */}
          <div className="adm-form">
            <h3 className="adm-subtitle">Set petty cash</h3>
            <SetPettyCash onSaved={fetchPettyCashRange} />
          </div>

          {/* History */}
          <div className="adm-history">
            <h3 className="adm-subtitle">Petty cash history</h3>

            <div className="adm-filters">
              <label className="adm-field">
                <span className="adm-fieldlabel">From</span>
                <input
                  className="adm-input"
                  type="date"
                  value={pettyCashRangeStart}
                  onChange={(e) => setPettyCashRangeStart(e.target.value)}
                />
              </label>
              <label className="adm-field">
                <span className="adm-fieldlabel">To</span>
                <input
                  className="adm-input"
                  type="date"
                  value={pettyCashRangeEnd}
                  onChange={(e) => setPettyCashRangeEnd(e.target.value)}
                />
              </label>
              <button className="adm-btn adm-btn--ghost" onClick={fetchPettyCashRange} disabled={pettyCashRangeLoading}>
                {pettyCashRangeLoading ? 'Searching…' : 'Search'}
              </button>
            </div>

            <Notice kind="error">{pettyCashRangeError}</Notice>

            {!pettyCashRangeLoading && pettyCashRangeResults.length === 0 && !pettyCashRangeError && (
              <Empty>No petty cash entries between these dates.</Empty>
            )}

            {pettyCashRangeResults.length > 0 && (
              <>
                <div className="adm-table" role="table" aria-label="Petty cash history">
                  <div className="adm-tr adm-tr--head adm-tr--petty" role="row">
                    <span role="columnheader">Counter</span>
                    <span role="columnheader">Date</span>
                    <span role="columnheader" className="adm-right">Amount</span>
                    <span role="columnheader" className="adm-right">Status</span>
                  </div>
                  {pettyCashRangeResults.map((p) => (
                    <div key={p.id} className="adm-tr adm-tr--petty" role="row">
                      <span role="cell" className="adm-strong">
                        {counterName(p.counterId) || `Counter #${p.counterId}`}
                      </span>
                      <span role="cell" className="adm-muted" data-label="Date">{fmtDate(p.date)}</span>
                      <span role="cell" className="adm-right adm-num" data-label="Amount">{money(p.pettyCash)}</span>
                      <span role="cell" className="adm-right" data-label="Status">{p.reported != null
                          ? <span className="adm-pill adm-pill--bad">Cashier reports {money(p.reported)}</span>
                          : <StatusPill accepted={p.accepted} />}</span>
                    </div>
                  ))}
                </div>
                <p className="adm-total">
                  Total for this range <strong className="adm-num">{money(pettyCashTotal)}</strong>
                </p>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

/* ───────────── styles ─────────────
   One scoped stylesheet (prefix "adm") so the layout can respond to screen size
   and show keyboard focus, which inline style objects cannot do. */
const css = `
.adm {
  --ink: #1d2433;
  --ink-soft: #5b6475;
  --ink-faint: #8a92a3;
  --line: #e3e6ec;
  --surface: #ffffff;
  --accent: #0b6bcb;
  --accent-dark: #0954a1;
  --ok: #1e7f43;
  --ok-bg: #e6f4ea;
  --wait: #9a5b00;
  --wait-bg: #fff3d6;
  --bad: #b42318;
  --bad-bg: #fdecea;

  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 1040px;
  margin: 0 auto;
  padding: 20px 16px 40px;
  color: var(--ink);
  font-family: inherit;
  font-size: 0.95rem;
  line-height: 1.45;
}
.adm *, .adm *::before, .adm *::after { box-sizing: border-box; }

.adm-panel {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 20px;
}
.adm-panel__head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 16px;
}
.adm-title { margin: 0; font-size: 1.15rem; font-weight: 700; }
.adm-subtitle { margin: 0 0 12px; font-size: 1rem; font-weight: 700; }
.adm-sub { margin: 4px 0 0; color: var(--ink-soft); font-size: 0.88rem; }

.adm-muted { color: var(--ink-soft); }
.adm-strong { font-weight: 600; }
.adm-right { text-align: right; justify-self: end; }
.adm-num { font-variant-numeric: tabular-nums; }
.adm-fieldlabel { display: block; font-size: 0.8rem; font-weight: 600; color: var(--ink-soft); margin-bottom: 4px; }

/* buttons */
.adm-btn {
  appearance: none;
  border: 1px solid transparent;
  border-radius: 8px;
  padding: 9px 16px;
  font: inherit;
  font-weight: 600;
  font-size: 0.88rem;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.15s, border-color 0.15s;
}
.adm-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.adm-btn--primary { background: var(--accent); color: #fff; }
.adm-btn--primary:hover:not(:disabled) { background: var(--accent-dark); }
.adm-btn--ghost { background: #fff; color: var(--ink); border-color: #c9ceda; }
.adm-btn--ghost:hover:not(:disabled) { background: #f1f3f7; }
.adm-btn--block { width: 100%; padding: 11px 16px; }
.adm-btn:focus-visible, .adm-input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* inputs */
.adm-field { display: flex; flex-direction: column; min-width: 0; }
.adm-input {
  width: 100%;
  padding: 9px 10px;
  border: 1px solid #c9ceda;
  border-radius: 8px;
  background: #fff;
  color: var(--ink);
  font: inherit;
  font-size: 0.92rem;
}
.adm-input:disabled { background: #f1f3f7; color: var(--ink-faint); }
.adm-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  margin-bottom: 16px;
}
.adm-filters .adm-field { width: 170px; }

/* notices */
.adm-notice { margin: 0 0 14px; padding: 10px 12px; border-radius: 8px; font-size: 0.88rem; }
.adm-notice--error { background: var(--bad-bg); color: var(--bad); }
.adm-notice--success { background: var(--ok-bg); color: var(--ok); }
.adm-empty {
  margin: 0;
  padding: 22px 16px;
  text-align: center;
  color: var(--ink-soft);
  background: #fafbfc;
  border: 1px dashed var(--line);
  border-radius: 8px;
}

/* status pill */
.adm-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 600;
}
.adm-pill::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.adm-pill--ok { background: var(--ok-bg); color: var(--ok); }
.adm-pill--bad { background: var(--bad-bg); color: var(--bad); }
.adm-pill--wait { background: var(--wait-bg); color: var(--wait); }

/* cash figure */
.adm-cash { display: inline-flex; flex-direction: column; line-height: 1.2; }
.adm-cash__amount { font-size: 1.05rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.adm-cash__count { font-size: 0.76rem; color: var(--ink-faint); margin-top: 2px; }

/* counter cash summary beside Search */
.adm-sum {
  margin-left: auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  text-align: right;
  padding: 8px 14px;
  border: 1px solid #cfe0f5;
  border-radius: 8px;
  background: #f4f8fd;
}
.adm-sum .adm-fieldlabel { margin-bottom: 0; }
.adm-sum__total { font-size: 1.25rem; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.3; }
.adm-sum__parts { font-size: 0.78rem; color: var(--ink-soft); }
.adm-sum__warn { font-size: 0.76rem; color: var(--bad); margin-top: 2px; }

/* pending requests: the rows that need a decision */
.adm-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.adm-request {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
  align-items: center;
  gap: 16px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-left: 4px solid #e0a100;
  border-radius: 8px;
  background: #fffdf6;
}
.adm-request__who { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.adm-request__name { font-weight: 700; font-size: 1rem; }
.adm-request__total { padding-left: 14px; border-left: 1px solid #f0e3b8; }
.adm-request__decide { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; }
.adm-request__decide .adm-input { flex: 1 1 220px; width: auto; }
.adm .adm-btn--deny { color: var(--bad); }
.adm-comment { grid-column: 1 / -1; overflow-wrap: anywhere; }

/* cash transactions of a settlement */
.adm-txn { grid-column: 1 / -1; min-width: 0; }
.adm-txn summary { cursor: pointer; font-weight: 600; }
.adm-txn__body { max-height: 260px; overflow: auto; margin-top: 8px; border: 1px solid var(--line); border-radius: 8px; padding: 4px 10px; }
.adm-txn table { width: 100%; border-collapse: collapse; font-size: 0.85rem; font-variant-numeric: tabular-nums; }
.adm-txn th, .adm-txn td { padding: 5px 4px; text-align: left; border-bottom: 1px solid var(--line); }
.adm-txn th:last-child, .adm-txn td:last-child { text-align: right; }
.adm-txn__shift { margin: 8px 0 4px; font-weight: 700; }
.adm-txn__none { margin: 8px 0; }

/* tables (div grids so they can reflow on phones) */
.adm-table { border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
.adm-tr {
  display: grid;
  align-items: center;
  gap: 12px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--line);
}
.adm-tr:last-child { border-bottom: none; }
.adm-tr--head { background: #f4f5f8; color: var(--ink-soft); font-size: 0.8rem; font-weight: 600; }
.adm-tr--settle { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1.2fr) minmax(0, 1fr) 100px; }
.adm-tr--petty { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) 100px; }
.adm-tr:not(.adm-tr--head):hover { background: #fafbfc; }

.adm-total { margin: 12px 0 0; text-align: right; color: var(--ink-soft); font-size: 0.9rem; }
.adm-total strong { color: var(--ink); margin-left: 6px; }

/* petty cash layout */
.adm-split { display: grid; grid-template-columns: minmax(260px, 340px) minmax(0, 1fr); gap: 28px; align-items: start; }
.adm-form { display: flex; flex-direction: column; gap: 14px; }
.adm-form .adm-notice { margin: 0; }
.adm-form__row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.adm-history { min-width: 0; }
.adm-history .adm-filters .adm-field { width: 150px; }

/* phones */
@media (max-width: 720px) {
  .adm { padding: 12px 10px 32px; }
  .adm-panel { padding: 16px 14px; }
  .adm-split { grid-template-columns: 1fr; gap: 24px; }
  .adm-filters .adm-field, .adm-history .adm-filters .adm-field { width: calc(50% - 6px); }
  .adm-filters .adm-btn { width: 100%; }
  .adm-sum { width: 100%; margin-left: 0; align-items: flex-start; text-align: left; }

  .adm-request { grid-template-columns: 1fr; gap: 10px; }
  .adm-request__total { padding-left: 0; border-left: none; }
  .adm-request .adm-btn { width: 100%; }

  .adm-tr--head { display: none; }
  .adm-tr--settle, .adm-tr--petty { grid-template-columns: 1fr 1fr; row-gap: 6px; }
  .adm-tr--settle > :first-child, .adm-tr--petty > :first-child { grid-column: 1 / -1; }
  .adm-tr [data-label]::before {
    content: attr(data-label);
    display: block;
    font-size: 0.72rem;
    color: var(--ink-faint);
    font-weight: 600;
  }
  .adm-right { text-align: left; justify-self: start; }
}

@media (prefers-reduced-motion: reduce) {
  .adm-btn { transition: none; }
}

/* The page sits beside the bill, so lay out by its own width, not the screen's */
.adm { container-type: inline-size; }
@container (max-width: 820px) {
  .adm-split { grid-template-columns: minmax(0, 1fr); gap: 24px; }
  .adm-panel { padding: 16px 14px; }
  .adm-request { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .adm-request__total { padding-left: 0; border-left: 0; }
  .adm-table { overflow-x: auto; }
  .adm-tr { gap: 8px; }
  .adm-tr--settle { min-width: 420px; }
  .adm-tr--petty { min-width: 420px; }
  .adm-sum { width: 100%; margin-left: 0; align-items: flex-start; text-align: left; }
}
`;

export default Admin;