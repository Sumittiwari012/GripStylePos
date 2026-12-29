import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

const VALID = /^\d{1,9}(\.\d{1,2})?$/;
const money = (n) => `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

const words = (n) => {
  if (n < 20) return ONES[n];
  if (n < 100) return `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim();
  const [size, name] = [[10000000, 'crore'], [100000, 'lakh'], [1000, 'thousand'], [100, 'hundred']]
    .find(([s]) => n >= s);
  return `${words(Math.floor(n / size))} ${name} ${words(n % size)}`.trim();
};

const inWords = (value) => {
  const [rupees, paise] = Number(value).toFixed(2).split('.').map(Number);
  const text = `${words(rupees) || 'zero'} rupees${paise ? ` and ${words(paise)} paise` : ''} only`;
  return text[0].toUpperCase() + text.slice(1);
};

function Dialog({ title, help, amount, submitLabel, done }) {
  const ref = useRef(null);
  const fixed = amount !== undefined; // amount already typed: only confirm it
  const [value, setValue] = useState(fixed ? String(amount) : '');
  const [confirming, setConfirming] = useState(fixed);
  const valid = VALID.test(value);

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);

  const button = { flex: 1, padding: 12, borderRadius: 8, border: '1px solid #64748b', background: 'transparent', color: 'inherit', font: 'inherit', fontWeight: 700, cursor: 'pointer' };
  const primary = { ...button, border: 0, background: 'var(--acc, #0284c7)', color: '#fff' };

  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); done(null); }}
      style={{ width: 'min(420px, 92vw)', boxSizing: 'border-box', padding: 24, borderRadius: 14, border: '1px solid #334155', background: '#111c2e', color: '#f8fafc' }}>
      <form onSubmit={(e) => { e.preventDefault(); if (valid) setConfirming(true); }}>
        <h2 style={{ margin: '0 0 8px', fontSize: 20 }}>{confirming ? 'Are you sure?' : title}</h2>
        <p style={{ margin: '0 0 16px', color: '#cbd5e1' }}>
          {confirming ? 'You are about to provide this amount:' : help}
        </p>

        {!confirming && (
          <input autoFocus inputMode="decimal" aria-label="Amount in rupees" placeholder="0.00" autoComplete="off"
            value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ''))}
            style={{ boxSizing: 'border-box', width: '100%', padding: 12, fontSize: 24, borderRadius: 8, border: '1px solid #64748b', background: '#fff', color: '#000' }} />
        )}

        <div aria-live="polite" style={{ minHeight: 68, margin: '12px 0', textAlign: 'center' }}>
          {valid ? (
            <>
              <div style={{ fontSize: 32, fontWeight: 800 }}>{money(value)}</div>
              <div style={{ color: '#cbd5e1' }}>{inWords(value)}</div>
            </>
          ) : value && <div style={{ color: '#fca5a5' }}>Enter a valid amount, with up to 2 decimals.</div>}
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          {confirming ? (
            <>
              {/* Focus starts here so a double Enter cannot submit by accident */}
              <button key="back" autoFocus type="button" style={button}
                onClick={() => (fixed ? done(null) : setConfirming(false))}>Go back</button>
              <button key="yes" type="button" style={primary} onClick={() => done(value)}>{submitLabel}</button>
            </>
          ) : (
            <>
              <button key="cancel" type="button" style={button} onClick={() => done(null)}>Cancel</button>
              <button key="next" type="submit" style={{ ...primary, opacity: valid ? 1 : 0.5 }} disabled={!valid}>Review amount</button>
            </>
          )}
        </div>
      </form>
    </dialog>
  );
}

const open = (props) => new Promise((resolve) => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const done = (result) => {
    root.unmount();
    host.remove();
    resolve(result);
  };
  root.render(<Dialog {...props} done={done} />);
});

// Replaces window.prompt: resolves to the amount as a string, or null if cancelled
export const askCashAmount = () => open({
  title: 'Count your drawer',
  help: 'Count all the cash in the drawer, including petty cash, and enter the total.',
  submitLabel: 'Yes, submit and log out'
});

// Confirms an amount that is already typed: resolves to null if the person goes back
export const confirmCashAmount = (amount, submitLabel) => open({ amount, submitLabel });
