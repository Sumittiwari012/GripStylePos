import React, { useState, useEffect } from 'react';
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

// The circle leaves Cash out
const CHART_METHODS = Object.entries(METHOD_META).filter(([label]) => label !== 'Cash');

function Report() {
  const [reportData, setReportData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  
  const [settling, setSettling] = useState(false);
  const [settleMessage, setSettleMessage] = useState('');

  // "none"      → no settlement ever requested this session, button is red and clickable
  // "pending"   → a settlement request is in flight, button gray & locked
  // "completed" → already settled, button green & locked
  const [settlementStatus, setSettlementStatus] = useState('none');

  const [checkingStatus, setCheckingStatus] = useState(true);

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

  // Today's report
  const fetchReport = async () => {
    const today = todayStr();
    setIsLoading(true);
    setError('');
    try {
      const counterId = localStorage.getItem('counterId');
      const params = new URLSearchParams({ startDate: today, endDate: today });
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

  useEffect(() => {
    fetchReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Share of each method in the card + UPI + wallet total (Cash is left out)
  const amounts = CHART_METHODS.map(([label, meta]) => ({
    name: label,
    color: meta.color,
    value: Number(reportData?.[meta.key]?.totalAmount ?? 0)
  }));
  const total = amounts.reduce((sum, a) => sum + a.value, 0);
  let filled = 0;
  const shares = amounts.map((a) => {
    const share = total > 0 ? (a.value / total) * 100 : 0;
    const from = filled;
    filled += share;
    return { ...a, share, from, to: filled };
  });
  const ring = total > 0
    ? `conic-gradient(${shares.map((a) => `${a.color} ${a.from}% ${a.to}%`).join(', ')})`
    : 'var(--line)';

  const settlementButtonLabel = checkingStatus
    ? 'Checking...'
    : settling
    ? 'Processing...'
    : settlementStatus === 'pending'
    ? 'Pending'
    : settlementStatus === 'completed'
    ? 'Settled'
    : 'Settlement';

  return (
    <div className="rp" style={{ alignItems: 'center' }}>
      <button
        type="button"
        className={`rp-settle rp-settle--${checkingStatus ? 'pending' : settlementStatus}`}
        style={{ alignSelf: 'flex-end' }}
        onClick={handleSettlement}
        disabled={settling || checkingStatus || settlementStatus !== 'none'}
      >
        {settlementButtonLabel}
      </button>

      {settleMessage && <p role="status">{settleMessage}</p>}
      {error && <p className="rp-error">{error}</p>}
      {isLoading && <p>Loading...</p>}

      {reportData && (
        <div style={{ ...styles.circle, background: ring }}>
          <div style={styles.centre}>
            {shares.map((a) => (
              <div key={a.name} style={styles.row}>
                <span style={{ color: a.color }}>● {a.name}</span>
                <strong>{a.share.toFixed(1)}%</strong>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  circle: {
    width: 'min(420px, 90%)',
    aspectRatio: '1',
    borderRadius: '50%',
    display: 'grid',
    placeItems: 'center',
    marginTop: '24px'
  },
  centre: {
    width: '78%',
    aspectRatio: '1',
    borderRadius: '50%',
    background: 'rgb(var(--solid))',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    gap: '10px',
    fontSize: '1.2rem'
  },
  row: { display: 'flex', justifyContent: 'space-between', gap: '16px', width: '60%' }
};

export default Report;