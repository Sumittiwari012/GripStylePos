import React, { useState, useEffect, useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';
import './report.css';

const API_BASE_URL = 'https://gripstyleapi.runasp.net';

const METHOD_META = {
  Cash: { key: 'cash', color: '#f59e0b' },
  Card: { key: 'card', color: 'var(--acc, #06b6d4)' },
  UPI: { key: 'upi', color: '#8b5cf6' },
  Wallet: { key: 'wallet', color: '#10b981' }
};

const formatDateForApi = (date) => {
  // yyyy-MM-dd — sent as a plain date, backend treats it as date-only
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const todayStr = () => formatDateForApi(new Date());

// The Trend chart leaves Cash out
const CHART_METHODS = Object.entries(METHOD_META).filter(([label]) => label !== 'Cash');

function Report() {
  const [startDate, setStartDate] = useState(todayStr());
  const [endDate, setEndDate] = useState(todayStr());
  const [reportData, setReportData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [chartType, setChartType] = useState('bar'); // 'bar' | 'line'

  const [settling, setSettling] = useState(false);
  const [settleMessage, setSettleMessage] = useState('');

  // "none"      → no settlement ever requested this session, button is red and clickable
  // "pending"   → a settlement request is in flight, button gray & locked
  // "completed" → already settled, button green & locked
  const [settlementStatus, setSettlementStatus] = useState('none');

  const [checkingStatus, setCheckingStatus] = useState(true);

  // ── Petty cash for the current session (read-only) ──
  const [pettyCashInfo, setPettyCashInfo] = useState(null);
  const [pettyCashLoading, setPettyCashLoading] = useState(true);
  const [pettyCashError, setPettyCashError] = useState('');

  // ── Settlement status check ──
  useEffect(() => {
    const checkSettlementStatus = async () => {
      const counterId = localStorage.getItem('counterId');
      if (!counterId) {
        setCheckingStatus(false);
        return;
      }
      try {
        const response = await fetch(`${API_BASE_URL}/api/SettlementRequest/status/${counterId}`);

        if (!response.ok) {
          setSettlementStatus('none');
          return;
        }

        const data = await response.json();

        // API returns { status: "none" | "pending" | "completed" }
        if (data.status === 'pending' || data.status === 'completed') {
          setSettlementStatus(data.status);
        } else {
          setSettlementStatus('none');
        }
      } catch (err) {
        console.error('Settlement status check error:', err);
      } finally {
        setCheckingStatus(false);
      }
    };

    checkSettlementStatus();
  }, []);

  // ── Fetch this session's petty cash on load (read-only display) ──
  useEffect(() => {
    const fetchPettyCash = async () => {
      const counterId = localStorage.getItem('counterId');
      if (!counterId) {
        setPettyCashLoading(false);
        return;
      }
      setPettyCashLoading(true);
      setPettyCashError('');
      try {
        const response = await fetch(`${API_BASE_URL}/api/PettyCash/LatestPettyCashByCounterId?CounterId=${counterId}`);
        const data = await response.json();

        if (!response.ok) {
          setPettyCashError(data.message || 'Could not load petty cash.');
          return;
        }

        setPettyCashInfo(data);
      } catch (err) {
        console.error('Petty cash check error:', err);
        setPettyCashError('Could not reach the server.');
      } finally {
        setPettyCashLoading(false);
      }
    };

    fetchPettyCash();
  }, []);

  const handleSettlement = async () => {
    if (settlementStatus !== 'none') return;

    const confirmed = window.confirm('Are you sure you want to initiate settlement?');
    if (!confirmed) return;

    const counterId = localStorage.getItem('counterId');
    if (!counterId) {
      setSettleMessage('No counter ID found. Please log in again.');
      return;
    }

    setSettling(true);
    setSettleMessage('');
    try {
      const response = await fetch(`${API_BASE_URL}/api/SettlementRequest/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ counterId: Number(counterId) })
      });
      const data = await response.json();

      if (!response.ok) {
        setSettleMessage(data.message || 'Could not initiate settlement.');
        if (response.status === 400) {
          setSettlementStatus('pending');
        }
        return;
      }

      setSettleMessage('Settlement request initiated.');
      setSettlementStatus('pending');
    } catch (err) {
      console.error('Settlement error:', err);
      setSettleMessage('Could not reach the server. Please try again.');
    } finally {
      setSettling(false);
    }
  };

  const fetchReport = async (rangeStart = startDate, rangeEnd = endDate) => {
    if (!rangeStart || !rangeEnd) {
      setError('Please select both a start and end date.');
      return;
    }
    if (new Date(rangeStart) > new Date(rangeEnd)) {
      setError('Start date cannot be after end date.');
      return;
    }

    setIsLoading(true);
    setError('');
    try {
      const counterId = localStorage.getItem('counterId');
      const params = new URLSearchParams({ startDate: rangeStart, endDate: rangeEnd });
      if (counterId) {
        params.set('counterId', counterId);
      }
      const url = `${API_BASE_URL}/DateRangeReport?${params}`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Request failed with status ${res.status}`);
      }
      const data = await res.json();
      setReportData(data);
    } catch (err) {
      console.error('Failed to load report:', err);
      setError(err.message || 'Failed to load report. Please try again.');
      setReportData(null);
    } finally {
      setIsLoading(false);
    }
  };

  // Load today's report by default on mount
  useEffect(() => {
    fetchReport(todayStr(), todayStr());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Build one combined dataset: date -> { Card, UPI, Wallet } (Cash is not charted)
  const chartData = useMemo(() => {
    if (!reportData) return [];

    const byDate = {};

    CHART_METHODS.forEach(([label, meta]) => {
      const section = reportData[meta.key];
      if (!section?.invoices) return;

      section.invoices.forEach((inv) => {
        const dateKey = (inv.paymentDate || '').slice(0, 10); // yyyy-MM-dd
        if (!byDate[dateKey]) {
          byDate[dateKey] = { date: dateKey, Card: 0, UPI: 0, Wallet: 0 };
        }
        byDate[dateKey][label] += inv.amountPaid;
      });
    });

    return Object.values(byDate).sort((a, b) => (a.date > b.date ? 1 : -1));
  }, [reportData]);

  const money = (value) => `₹${Number(value ?? 0).toFixed(2)}`;

  // Amounts by method for the donut (Cash amounts are never shown)
  const breakdown = CHART_METHODS.map(([label, meta]) => ({
    name: label,
    color: meta.color,
    value: Number(reportData?.[meta.key]?.totalAmount ?? 0)
  }));

  const settlementButtonLabel = checkingStatus
    ? 'Checking...'
    : settling
    ? 'Processing...'
    : settlementStatus === 'pending'
    ? 'Pending'
    : settlementStatus === 'completed'
    ? 'Settled'
    : 'Settlement';

  const axes = (
    <>
      <CartesianGrid vertical={false} />
      <XAxis dataKey="date" tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
      <YAxis tick={{ fontSize: 12 }} tickLine={false} axisLine={false} tickFormatter={(v) => `₹${v}`} />
      <Tooltip formatter={money} />
    </>
  );

  return (
    <div className="rp">
      <header className="rp-head">
        <div>
          <h2>Payments report</h2>
          <p>Collections by payment method for this counter.</p>
        </div>
        {!pettyCashLoading && !pettyCashError && pettyCashInfo?.pettyCash != null && (
          <span className="rp-petty">Petty cash <strong>{money(pettyCashInfo.pettyCash)}</strong></span>
        )}
        <button
          type="button"
          className={`rp-settle rp-settle--${checkingStatus ? 'pending' : settlementStatus}`}
          onClick={handleSettlement}
          disabled={settling || checkingStatus || settlementStatus !== 'none'}
        >
          {settlementButtonLabel}
        </button>
      </header>

      {settleMessage && <p role="status">{settleMessage}</p>}
      {pettyCashError && <p className="rp-error">{pettyCashError}</p>}

      <div className="rp-panel rp-filter">
        <label>From <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
        <label>To <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></label>
        <button type="button" className="rp-primary" onClick={() => fetchReport()} disabled={isLoading}>
          {isLoading ? 'Loading...' : 'Get report'}
        </button>
      </div>

      {error && <p className="rp-error">{error}</p>}

      {reportData && (
        <>
          <div className="rp-kpis">
            {Object.entries(METHOD_META).map(([label, meta]) => {
              const count = reportData[meta.key]?.transactionCount ?? 0;
              return (
                <div key={label} className="rp-panel rp-kpi" style={{ '--c': meta.color }}>
                  <i aria-hidden="true">{{ Cash: '💵', Card: '💳', UPI: '📱', Wallet: '👛' }[label]}</i>
                  <span>{label}</span>
                  <strong>{label === 'Cash' ? count : money(reportData[meta.key]?.totalAmount)}</strong>
                  <small>{label === 'Cash' ? `transaction${count === 1 ? '' : 's'}` : `${count} transaction${count === 1 ? '' : 's'}`}</small>
                </div>
              );
            })}
          </div>

          <div className="rp-charts">
            <section className="rp-panel">
              <div className="rp-title">
                <div>
                  <h3>Sales trend</h3>
                  <p>Card, UPI and wallet by date</p>
                </div>
                <div className="rp-toggle">
                  {[['bar', 'Bar'], ['line', 'Line']].map(([value, text]) => (
                    <button type="button" key={value} aria-pressed={chartType === value} onClick={() => setChartType(value)}>
                      {text}
                    </button>
                  ))}
                </div>
              </div>
              {chartData.length === 0 ? (
                <p className="rp-empty">No data to chart for this range.</p>
              ) : (
                <ResponsiveContainer width="100%" height={280}>
                  {chartType === 'line' ? (
                    <AreaChart data={chartData}>
                      {axes}
                      {CHART_METHODS.map(([label, meta]) => (
                        <Area key={label} type="monotone" dataKey={label} stroke={meta.color} fill={meta.color} fillOpacity={0.16} strokeWidth={3} dot={{ r: 4 }} />
                      ))}
                    </AreaChart>
                  ) : (
                    <BarChart data={chartData}>
                      {axes}
                      {CHART_METHODS.map(([label, meta]) => (
                        <Bar key={label} dataKey={label} fill={meta.color} radius={[8, 8, 0, 0]} maxBarSize={36} />
                      ))}
                    </BarChart>
                  )}
                </ResponsiveContainer>
              )}
            </section>

            <section className="rp-panel">
              <h3>Payment breakdown</h3>
              <p>Split across card, UPI and wallet</p>
              {breakdown.some((b) => b.value > 0) ? (
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie data={breakdown} dataKey="value" innerRadius="70%" outerRadius="95%" stroke="none">
                      {breakdown.map((b) => <Cell key={b.name} fill={b.color} />)}
                    </Pie>
                    <Tooltip formatter={money} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <p className="rp-empty">No payments to split.</p>
              )}
              {breakdown.map((b) => (
                <div key={b.name} className="rp-legend">
                  <span style={{ '--c': b.color }}>{b.name}</span>
                  <strong>{money(b.value)}</strong>
                </div>
              ))}
            </section>
          </div>

          <div className="rp-lists">
            {CHART_METHODS.map(([label, meta]) => {
              const invoices = reportData[meta.key]?.invoices ?? [];
              return (
                <section key={label} className="rp-panel">
                  <h3>{label} invoices</h3>
                  {invoices.length === 0 ? (
                    <p className="rp-empty">No transactions.</p>
                  ) : (
                    <ul>
                      {invoices.map((inv, idx) => (
                        <li key={`${inv.invoiceNumber}-${idx}`}>
                          <span>{inv.invoiceNumber}<small>{(inv.paymentDate || '').slice(0, 10)}</small></span>
                          <strong>{money(inv.amountPaid)}</strong>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export default Report;