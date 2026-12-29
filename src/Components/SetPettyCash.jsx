import React, { useState, useEffect } from 'react';

const API = 'https://gripstyleapi.runasp.net/api/PettyCash';

export default function SetPettyCash({ onSaved }) {
  const [counters, setCounters] = useState([]);
  const [counterId, setCounterId] = useState('');
  const [current, setCurrent] = useState(null); // amount already set
  const [isSet, setIsSet] = useState(false); // true even when the amount set is 0
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    fetch(`${API}/counters`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then(setCounters)
      .catch(() => setMessage('Could not load counters.'));
  }, []);

  useEffect(() => {
    setCurrent(null);
    setEditing(false);
    setAmount('');
    setMessage('');
    if (!counterId) return undefined;

    let ignore = false;
    fetch(`${API}/current/${counterId}`)
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => {
        if (ignore) return;
        setCurrent(Number(data.amount || 0));
        setIsSet(data.isSet ?? Number(data.amount) > 0);
      })
      .catch(() => {
        if (ignore) return;
        setCurrent(0); // still show the amount box
        setIsSet(false);
        setMessage('Could not load the current amount. You can still set a new one.');
      });
    return () => { ignore = true; };
  }, [counterId]);

  const save = async () => {
    const value = parseFloat(amount);
    if (!(value >= 0)) {
      setMessage('Please enter a valid amount.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      const res = await fetch(`${API}/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: Number(localStorage.getItem('userId')),
          counterId: Number(counterId),
          pettyCash: value,
          date: new Date().toLocaleDateString('en-CA')
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(data.message || 'Could not set petty cash.');
        return;
      }
      setCurrent(value);
      setIsSet(true);
      setEditing(false);
      setAmount('');
      setMessage(data.assignedToActiveSession
        ? 'Petty cash replaced for the open session. The cashier must accept it again.'
        : 'Petty cash set. It applies from the next login.');
      onSaved?.();
    } catch {
      setMessage('Could not reach the server.');
    } finally {
      setSaving(false);
    }
  };

  const locked = isSet && !editing;

  return (
    <>
      <label className="adm-field">
        <span className="adm-fieldlabel">Counter</span>
        <select className="adm-input" value={counterId} disabled={saving} onChange={(e) => setCounterId(e.target.value)}>
          <option value="">Select a counter</option>
          {counters.map((c) => <option key={c.id} value={c.id}>{c.counterName}</option>)}
        </select>
      </label>

      {current !== null && (locked ? (
        <p>
          Petty cash is set to <strong>₹{current.toFixed(2)}</strong>{' '}
          <button type="button" className="adm-btn adm-btn--ghost" onClick={() => { setEditing(true); setMessage(''); }}>Change</button>
        </p>
      ) : (
        <>
          <input className="adm-input" type="number" min="0" step="0.01" placeholder="Enter amount"
            value={amount} onChange={(e) => setAmount(e.target.value)} />
          <button type="button" className="adm-btn adm-btn--primary adm-btn--block" onClick={save} disabled={saving}>
            {saving ? 'Saving...' : 'Set petty cash'}
          </button>
          {editing && <button type="button" className="adm-btn adm-btn--ghost" onClick={() => setEditing(false)}>Cancel</button>}
        </>
      ))}

      {message && <p role="status">{message}</p>}
    </>
  );
}