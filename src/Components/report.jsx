import React, { useState, useEffect } from 'react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';
import './report.css';
import PettyCashConfirm from './PettyCashConfirm';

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

function Report() {
  const [startDate, setStartDate] = useState(todayStr());
  const [endDate, setEndDate] = useState(todayStr());
  const [reportData, setReportData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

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

  const money = (value) => `₹${Number(value ?? 0).toFixed(2)}`;

  // Amounts by method for the circle, Cash included (only percentages are shown)
  const breakdown = Object.entries(METHOD_META).map(([label, meta]) => ({
    name: label,
    color: meta.color,
    value: Number(reportData?.[meta.key]?.totalAmount ?? 0)
  }));

  // Share of the total across all four methods
  const breakdownTotal = breakdown.reduce((sum, b) => sum + b.value, 0);
  const percent = (value) => `${breakdownTotal > 0 ? ((Number(value) / breakdownTotal) * 100).toFixed(1) : '0.0'}%`;

  // Percentage written inside each slice
  const sliceLabel = ({ cx, cy, midAngle, outerRadius, value }) => {
    if (!value) return null;
    const onlySlice = value === breakdownTotal;
    const radius = onlySlice ? 0 : outerRadius * 0.65;
    const angle = (-midAngle * Math.PI) / 180;
    return (
      <text x={cx + radius * Math.cos(angle)} y={cy + radius * Math.sin(angle)} fill="#fff"
        textAnchor="middle" dominantBaseline="central" fontSize={18} fontWeight={800}>
        {percent(value)}
      </text>
    );
  };

  return (
    <div className="rp">
      <header className="rp-head">
        <div>
          <h2>Payments report</h2>
          <p>Collections by payment method for this counter.</p>
        </div>
      </header>


      <PettyCashConfirm />

      <div className="rp-panel rp-filter">
        <label>From <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
        <label>To <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} /></label>
        <button type="button" className="rp-primary" onClick={() => fetchReport()} disabled={isLoading}>
          {isLoading ? 'Loading...' : 'Get report'}
        </button>
      </div>

      {error && <p className="rp-error">{error}</p>}

      {reportData && (
        <section className="rp-panel">
          {breakdownTotal > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 24 }}>
              <div style={{ flex: '1 1 300px', minWidth: 0 }}>
                <ResponsiveContainer width="100%" height={360}>
                  <PieChart>
                    <Pie data={breakdown} dataKey="value" outerRadius="95%" stroke="none"
                      label={sliceLabel} labelLine={false} isAnimationActive={false}>
                      {breakdown.map((b) => <Cell key={b.name} fill={b.color} />)}
                    </Pie>
                    <Tooltip formatter={percent} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              {/* Names beside the circle, matched by colour */}
              <div style={{ flex: '0 1 200px' }}>
                {breakdown.map((b) => (
                  <div key={b.name} className="rp-legend" style={{ justifyContent: 'flex-start' }}>
                    <span style={{ '--c': b.color }}>{b.name}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="rp-empty">No payments for this date range.</p>
          )}
        </section>
      )}
    </div>
  );
}

export default Report;