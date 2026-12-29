import React, { useState, useEffect, useCallback } from 'react';

const API = 'https://gripstyleapi.runasp.net/api/PettyCash';
const money = (n) => `₹${Number(n || 0).toFixed(2)}`;

export default function PettyCashConfirm() {
  const counterId = localStorage.getItem('counterId');
  const [info, setInfo] = useState(null);
  const [reporting, setReporting] = useState(false);
  const [actual, setActual] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!counterId) return;
    try {
      const res = await fetch(`${API}/session/${counterId}`);
      if (!res.ok) throw new Error();
      setInfo(await res.json());
    } catch {
      setError('Could not load petty cash.');
    }
  }, [counterId]);

  useEffect(() => { load(); }, [load]);

  const submit = async (amount) => {
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`${API}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ counterId: Number(counterId), actualAmount: amount })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || 'Could not save.');
        return;
      }
      setReporting(false);
      setActual('');
      await load();
    } catch {
      setError('Could not reach the server.');
    } finally {
      setSaving(false);
    }
  };

  if (!counterId) return null;

  const diff = actual === '' ? 0 : Number(actual) - Number(info?.pending || 0);
  const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' };

  return (
    <div className="rp-petty">
      {error && <p className="rp-error">{error}</p>}
      {info && (
        <div style={row}>
          <strong>Petty cash: {money(info.total)}</strong>
          {info.difference !== 0 && (
            <span className="rp-error">
              {info.difference < 0 ? 'Short' : 'Excess'} {money(Math.abs(info.difference))} reported
            </span>
          )}
          {!info.hasPending ? (
            <span style={{ color: '#10b981' }}>✓ Confirmed</span>
          ) : (
            <>
              <span>To confirm: {money(info.pending)}</span>
              {!reporting ? (
                <>
                  <button type="button" disabled={saving} onClick={() => submit(info.pending)}>Accept</button>
                  <button type="button" disabled={saving} onClick={() => setReporting(true)}>Report short / excess</button>
                </>
              ) : (
                <>
                  <input type="number" min="0" step="0.01" placeholder="Amount received"
                    value={actual} onChange={(e) => setActual(e.target.value)} />
                  {diff !== 0 && <span>{diff < 0 ? 'Short' : 'Excess'} {money(Math.abs(diff))}</span>}
                  <button type="button" disabled={saving || actual === '' || diff === 0} onClick={() => submit(Number(actual))}>Submit</button>
                  <button type="button" disabled={saving} onClick={() => setReporting(false)}>Cancel</button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
