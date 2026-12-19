import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { MODES, loadSettings, openCustomerWindow } from './customerDisplay';
import { getDeviceId, setDisplayAmount, setDisplayPaid } from './remoteDisplay';
import { comDisplay, useComDisplay, BAUD_RATES } from './comDisplay';
import './upiQrPayment.css';

// ── Config ────────────────────────────────────────────────────────────
// Must be the SAME backend (and database) the phone app talks to: the
// "payment received" call from the phone and the held WaitForPayment call
// from this window have to meet inside the same server process.
const UPI_API_BASE_URL = 'https://gripstyleapi.runasp.net';
const UPI_GATEWAY_ID = 1;   // id of the registered UPI phone (MRegisteredPhNumberGateway.Id)
const UPI_PAYEE_VPA = 'paytm.s2uj4tn@pty';
const UPI_PAYEE_NAME = 'Paytm';
// Both stay empty for this VPA: the new link has no aid or mc.
const UPI_AID = '';
const UPI_MCC = '';

// After a payment is accepted, the result card stays until the cashier presses
// Close. Set a number of milliseconds (e.g. 8000) to close it automatically.
const RESULT_AUTO_CLOSE_MS = 0;

// The COM port display shows the UPI ID on its welcome and QR screens.
comDisplay.configure({ upiId: UPI_PAYEE_VPA });

const API = `${UPI_API_BASE_URL}/api/Payments`;
const JSON_HEADERS = { 'Content-Type': 'application/json' };

// The transaction note (tn) carries the invoice number with every special
// character removed, so only letters and digits are left. That makes it easy to
// compare with the invoice. e.g. "MFS-1306-2026/27" becomes "MFS1306202627".
const cleanNote = (note) =>
  String(note ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 50);

// Payments from the Merchant Hub app that were already used by a QR,
// so one payment can never mark two QRs as paid.
const usedBridgePayments = new Set();
const sameText = (a, b) => {
  const x = cleanNote(a).toLowerCase();
  return x !== '' && x === cleanNote(b).toLowerCase();
};

// upi://pay?pa=...&pn=...&am=50.00&cu=INR&tn=<invoice>&tr=<invoice>[&mc=...][&aid=...]
// The transaction note (tn) and the transaction id / reference (tr) both carry the
// invoice number, cleaned the same way (letters and digits only).
// encodeURIComponent (not URLSearchParams) so spaces become %20, not "+".
const buildUpiLink = ({ amount, note }) => {
  const parts = [
    `pa=${encodeURIComponent(UPI_PAYEE_VPA)}`,
    `pn=${encodeURIComponent(UPI_PAYEE_NAME)}`,
    `am=${Number(amount).toFixed(2)}`,
    'cu=INR'
  ];
  const safeNote = cleanNote(note);
  if (safeNote) {
    parts.push(`tn=${encodeURIComponent(safeNote)}`);   // transaction note
  }
  if (UPI_MCC) parts.push(`mc=${encodeURIComponent(UPI_MCC)}`);
  if (UPI_AID) parts.push(`aid=${encodeURIComponent(UPI_AID)}`);
  return `upi://pay?${parts.join('&')}`;
};

// The API answers with JSON objects, JSON strings (BadRequest("...")) or nothing.
const readBody = async (res) => {
  const text = await res.text();
  if (!text) return '';
  try { return JSON.parse(text); } catch { return text; }
};

const errorText = (body, fallback) => {
  if (!body) return fallback;
  if (typeof body === 'string') return body;
  return body.message || body.title || fallback;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const formatClock = (totalSeconds) => {
  const m = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const s = String(totalSeconds % 60).padStart(2, '0');
  return `${m}:${s}`;
};

const rupees = (v) => `₹${Number(v).toFixed(2)}`;

const formatDateTime = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true
  });
};

// ── Result card: same details as the browser notification (no order / transaction id) ──
const TONES = {
  success: { bg: '#e9f7ec', border: '#28a745' },
  warning: { bg: '#fff3cd', border: '#e0a800' },
  danger: { bg: '#fdecea', border: '#dc3545' }
};

function ResultCard({ tone, title, rows, onDismiss }) {
  const c = TONES[tone] || TONES.success;
  return (
    <div
      role="status"
      style={{
        background: c.bg, border: `1px solid ${c.border}`, borderRadius: 8,
        padding: '10px 12px', margin: '10px 0', textAlign: 'left', fontSize: '0.9rem',
        position: 'relative'
      }}
    >
      {onDismiss && (
        <button
          onClick={onDismiss}
          aria-label="Dismiss"
          style={{
            position: 'absolute', top: 6, right: 8, background: 'none', border: 'none',
            fontSize: '1.2rem', cursor: 'pointer', color: '#666', lineHeight: 1
          }}
        >
          &times;
        </button>
      )}
      <div style={{ fontWeight: 700, marginBottom: 6, paddingRight: onDismiss ? 22 : 0 }}>{title}</div>
      {rows.filter(([, v]) => v).map(([label, value]) => (
        <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 2 }}>
          <span style={{ color: '#555' }}>{label}</span>
          <span style={{ fontWeight: 600, textAlign: 'right', overflowWrap: 'anywhere' }}>{value}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Two views of the same payment:
 *
 *  - CUSTOMER DISPLAY: a separate window/tab (opened by the parent with
 *    openCustomerWindow()) that shows only the amount, the QR code, the
 *    countdown and the result. No buttons.
 *  - OPERATOR PANEL: an overlay in the POS window with the status, Accept and
 *    Cancel. This is the only place the cashier controls the payment. It also
 *    shows the payment result (accepted / declined) with its details.
 *
 * If there is no customer display (panel mode, no second screen connected,
 * pop-up blocked, or the display was closed), the QR is shown in the
 * operator panel instead, right above Accept, so the payment can still be
 * taken and accepted from the one window.
 *
 * The COM port display (ESP32 over USB serial, see comDisplay.js) runs
 * alongside all of these modes. It gets the same screen commands as the serial
 * monitor page, following the payment:
 *   creating                  -> Pending screen
 *   waiting                   -> QR code screen
 *   paid                      -> Success screen, then Welcome
 *   declined attempt          -> Fail screen, then the QR again
 *   expired                   -> Fail screen, then Welcome
 *   cancelled / closed unpaid -> Cancel screen, then Welcome
 *   error                     -> Welcome
 *
 * The COM display is connected like on the serial monitor page: pick the baud
 * rate, press "Select port & connect", choose the COM port from the list.
 *
 * Payments are confirmed two ways, whichever comes first:
 *  1) Merchant Hub desktop app (instant): it sends 'paytm-bridge' messages
 *     straight into this page when it reads a payment from Paytm.
 *  2) The server (WaitForPayment): the fallback, also used in a normal browser.
 *
 * Props
 *  amount, invoiceNumber, customerName, gatewayId
 *  targetWindow           window opened by the parent for the customer display (or null)
 *  onDisplayWindowChange  (win) called when the display is re-opened, so the
 *                         parent can close it later
 *  onPaid(info)           once, when paid (auto-matched or Accept): { amount, payerName, requestId }
 *  onClose()              close everything (the parent should also close the display window)
 */
function UpiQrPayment({
  amount,
  invoiceNumber,
  customerName,
  gatewayId,
  targetWindow,
  onDisplayWindowChange,
  onPaid,
  onClose
}) {
  const customerId = UPI_GATEWAY_ID;

  // COM port display state: { supported, connected, connecting, error, baudRate }
  const com = useComDisplay();

  // The saved choice: 'panel' | 'window' | 'tab'
  const [displayMode] = useState(() => loadSettings().mode);

  // Customer panel mode: the device whose screen should show this QR ('' = not used)
  const [remoteId] = useState(() => (loadSettings().mode === MODES.REMOTE ? getDeviceId() : ''));

  // creating | waiting | paid | expired | error
  const [phase, setPhase] = useState('creating');
  const [qrAmount, setQrAmount] = useState(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [windowSeconds, setWindowSeconds] = useState(0);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [isClosing, setIsClosing] = useState(false);
  const [confirmingAccept, setConfirmingAccept] = useState(false);

  // Details of the accepted payment (shown in the operator panel once paid)
  const [result, setResult] = useState(null);
  // The last declined / failed payment attempt on this QR (the QR stays valid)
  const [failure, setFailure] = useState(null);

  // Customer display window
  const [displayWin, setDisplayWin] = useState(
    targetWindow && !targetWindow.closed ? targetWindow : null
  );
  const [portalEl, setPortalEl] = useState(null);
  // Size of the customer display window (a 5-inch screen is about 800x480)
  const [dispSize, setDispSize] = useState({ w: 800, h: 480 });

  const requestIdRef = useRef(null);
  const createdAtRef = useRef(0);       // when this QR was requested (for the Merchant Hub time check)
  const endAtRef = useRef(0);
  const settledRef = useRef(false);     // paid, or already cancelled: nothing left to clean up
  const paidFiredRef = useRef(false);   // onPaid must fire only once (auto-match OR manual accept)
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const cancelRequest = (requestId, keepalive = false) =>
    fetch(`${API}/CancelPaymentRequest`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ customerId, requestId }),
      keepalive
    });

  // Single place that marks the payment as paid.
  // `details` is the server's answer (invoiceNumber, paidAt, receivedAmount, amountMatches).
  const completePaid = ({ amount: paidAmount, payerName: who, requestId, manual = false, details = {} }) => {
    if (paidFiredRef.current) return;
    paidFiredRef.current = true;
    settledRef.current = true;
    setResult({
      manual,
      amount: paidAmount,
      payerName: who || '',
      invoice: details.invoiceNumber || invoiceNumber || '',
      paidAt: details.paidAt || new Date().toISOString(),
      receivedAmount: details.receivedAmount ?? null,
      amountMatches: details.amountMatches ?? null
    });
    setFailure(null);
    setPhase('paid');
    onPaidRef.current?.({ amount: paidAmount, payerName: who || '', requestId });
  };

  // ── Prepare the customer display window ──
  useEffect(() => {
    if (!displayWin) {
      setPortalEl(null);
      return undefined;
    }
    if (displayWin.closed) {
      setDisplayWin(null);
      return undefined;
    }
    const doc = displayWin.document;
    doc.title = `Customer display - UPI${invoiceNumber ? ` - ${invoiceNumber}` : ''}`;
    doc.body.style.margin = '0';
    doc.body.style.overflow = 'hidden';
    // copy the app's CSS into the new window
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((n) => {
      doc.head.appendChild(n.cloneNode(true));
    });
    const el = doc.createElement('div');
    doc.body.appendChild(el);
    setPortalEl(el);

    // Keep the QR sized to whatever screen the display is on
    const measure = () => setDispSize({ w: displayWin.innerWidth, h: displayWin.innerHeight });
    measure();
    displayWin.addEventListener('resize', measure);

    // If the window is closed by hand the payment keeps going; the QR then
    // shows in the operator panel.
    const poll = setInterval(() => {
      if (displayWin.closed) {
        clearInterval(poll);
        setDisplayWin(null);
      }
    }, 500);

    return () => {
      clearInterval(poll);
      try { displayWin.removeEventListener('resize', measure); } catch { /* gone */ }
      try { el.remove(); } catch { /* window already gone */ }
      setPortalEl(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayWin]);

  // Re-open the customer display (called from a click, so pop-ups are allowed)
  const openDisplay = () => {
    const win = openCustomerWindow();
    if (!win) {
      setError('No customer screen available. The QR stays in this window.');
      return;
    }
    setError('');
    onDisplayWindowChange?.(win);
    setDisplayWin(win);
  };

  // ── Create the request, then wait for the payment ──
  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    const { signal } = controller;

    settledRef.current = false;
    paidFiredRef.current = false;
    requestIdRef.current = null;
    setPhase('creating');
    setError('');
    setResult(null);
    setFailure(null);
    setConfirmingAccept(false);

    const run = async () => {
      if (!customerId) {
        setError('UPI is not set up on this counter (gateway id missing).');
        setPhase('error');
        return;
      }

      // 1) Register the amount; the server starts the payment window now.
      createdAtRef.current = Date.now();
      let created;
      try {
        const res = await fetch(`${API}/CreatePaymentRequest`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({
            customerId,
            name: customerName || '',
            // The payment is matched to this request by invoice number
            invoiceNumber: invoiceNumber || '',
            // UPI only carries 2 decimals; the server must store exactly what the QR shows
            amount: Math.round(Number(amount) * 100) / 100
          }),
          signal
        });
        const body = await readBody(res);
        if (!res.ok) throw new Error(errorText(body, `Could not create the QR (${res.status}).`));
        created = body;
      } catch (err) {
        if (disposed) return;
        setError(err.message || 'Could not reach the server.');
        setPhase('error');
        return;
      }

      // The window was closed while the request was being created.
      if (disposed) {
        cancelRequest(created.requestId, true).catch(() => {});
        return;
      }

      requestIdRef.current = created.requestId;
      endAtRef.current = Date.now() + created.windowSeconds * 1000;
      setQrAmount(created.amount);
      setWindowSeconds(created.windowSeconds);
      setSecondsLeft(created.windowSeconds);
      setPhase('waiting');

      // 2) Wait. The server holds each call for up to ~50s and answers
      //    "pending" if nothing happened, so just ask again.
      let failures = 0;
      while (!disposed) {
        try {
          const res = await fetch(`${API}/WaitForPayment/${created.requestId}`, { signal });
          const body = await readBody(res);
          if (!res.ok || typeof body !== 'object' || !body.status) {
            throw new Error(errorText(body, `Waiting failed (${res.status}).`));
          }
          failures = 0;

          if (body.status === 'pending') {
            // Re-sync the countdown with the server's clock.
            if (typeof body.secondsLeft === 'number') {
              endAtRef.current = Date.now() + body.secondsLeft * 1000;
            }
            setPhase((p) => (p === 'expired' ? 'waiting' : p));
            continue;
          }

          if (body.status === 'declined') {
            // A payment attempt failed. The QR is still valid, so show it and keep waiting.
            setFailure({
              amount: body.receivedAmount ?? body.amount,
              name: body.payerName || '',
              code: body.responseCode || '',
              at: body.paidAt || new Date().toISOString(),
              invoice: body.invoiceNumber || invoiceNumber || ''
            });
            continue;
          }

          if (body.status === 'paid') {
            completePaid({
              amount: body.amount ?? created.amount,
              payerName: body.payerName || '',
              requestId: created.requestId,
              details: body
            });
          } else if (body.status === 'expired') {
            setPhase('expired');
          } else {
            // cancelled / not_found: the request is gone
            settledRef.current = true;
            onCloseRef.current?.();
          }
          return;
        } catch (err) {
          if (disposed) return;
          failures += 1;
          if (failures >= 5) {
            setError('Lost connection to the server. Check the internet and try again.');
            setPhase('error');
            return;
          }
          await sleep(3000);
        }
      }
    };

    run();

    return () => {
      disposed = true;
      controller.abort();   // also tells the server to stop holding the call
      // Window closed or retried without paying: free the amount so the next
      // QR for the same amount is not seen as a clash.
      if (!settledRef.current && requestIdRef.current) {
        cancelRequest(requestIdRef.current, true).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const shownAmount = Number(qrAmount ?? amount);

  // ── Early confirmation from the Merchant Hub app (instant, no server trip) ──
  // The server path above keeps running as the fallback; completePaid ignores
  // a second "paid", so whichever arrives first wins.
  useEffect(() => {
    if (phase !== 'waiting' && phase !== 'expired') return undefined;
    const onMsg = (e) => {
      const m = e.data;
      if (e.origin !== window.location.origin) return;
      if (!m || m.source !== 'paytm-bridge' || m.type !== 'payment' || !m.payment) return;
      const p = m.payment;
      if (!p.key || usedBridgePayments.has(p.key)) return;

      // Same invoice (letters and digits only), same amount
      const invoiceOk = sameText(p.invoice, invoiceNumber) || sameText(p.comment, invoiceNumber);
      const amountOk = Math.abs(Number(p.amount) - shownAmount) < 0.005;
      // Paytm shows no seconds, so allow 2 minutes before this QR was created
      const timeOk = !p.ts || p.ts >= createdAtRef.current - 2 * 60 * 1000;
      if (!invoiceOk || !amountOk || !timeOk) return;

      usedBridgePayments.add(p.key);
      if (p.ok) {
        completePaid({
          amount: shownAmount,
          payerName: p.name || '',
          requestId: requestIdRef.current,
          details: {
            invoiceNumber,
            paidAt: p.ts ? new Date(p.ts).toISOString() : undefined,
            receivedAmount: Number(p.amount),
            amountMatches: true
          }
        });
      } else {
        setFailure({
          amount: p.amount,
          name: p.name || '',
          code: p.code || '',
          at: p.ts ? new Date(p.ts).toISOString() : new Date().toISOString(),
          invoice: invoiceNumber || ''
        });
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, shownAmount, invoiceNumber]);

  // ── Tell Merchant Hub to check Paytm every few seconds while this QR is waiting ──
  // (outside the app, window.paytmBridge does not exist and this does nothing)
  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    try { window.paytmBridge?.setFast?.(true); } catch { /* ignore */ }
    return () => { try { window.paytmBridge?.setFast?.(false); } catch { /* ignore */ } };
  }, [phase]);

  // ── Countdown (uses the display window's own timer when there is one, so it
  //    isn't throttled while that window is in front and the POS is behind) ──
  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    const host = displayWin && !displayWin.closed ? displayWin : window;
    const tick = () => {
      const left = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
      setSecondsLeft(left);
      // Keep listening: a payment a few seconds late can still be matched
      // by the server's clock tolerance. Retry cleans the old request up.
      if (left === 0) setPhase((p) => (p === 'waiting' ? 'expired' : p));
    };
    tick();
    const timer = host.setInterval(tick, 250);
    return () => host.clearInterval(timer);
  }, [phase, displayWin]);

  // ── After a payment: close by itself only if RESULT_AUTO_CLOSE_MS is set;
  //    otherwise the cashier closes the result card ──
  useEffect(() => {
    if (phase !== 'paid' || !RESULT_AUTO_CLOSE_MS) return undefined;
    const timer = setTimeout(() => onCloseRef.current?.(), RESULT_AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  // ── Operator: Cancel ──
  const handleClose = async () => {
    if (phase === 'paid' || !requestIdRef.current) {
      onClose?.();
      return;
    }
    setIsClosing(true);
    try {
      const res = await cancelRequest(requestIdRef.current);
      if (!res.ok) {
        // e.g. the payment landed a moment ago: stay open, the wait will report it
        setError(errorText(await readBody(res), 'Could not cancel the payment.'));
        return;
      }
      settledRef.current = true;
      onClose?.();
    } catch {
      // Server unreachable: close anyway so the counter is never stuck.
      // (The cleanup below retries the cancel in the background.)
      onClose?.();
    } finally {
      setIsClosing(false);
    }
  };

  // ── Operator: Accept (the money was received) ──
  const handleAccept = async () => {
    setIsClosing(true);
    setError('');
    // Counter accepts on its own authority (money seen on the phone/bank),
    // used when the server cannot be reached or no request exists.
    const acceptLocally = () =>
      completePaid({
        amount: qrAmount ?? amount,
        payerName: '',
        requestId: requestIdRef.current,
        manual: true
      });
    if (!requestIdRef.current) {
      acceptLocally();
      setIsClosing(false);
      setConfirmingAccept(false);
      return;
    }
    try {
      const res = await fetch(`${API}/ConfirmPayment`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          customerId,
          requestId: requestIdRef.current,
          payerName: 'Manual'
        })
      });
      const body = await readBody(res);
      if (!res.ok) {
        // e.g. "already completed": the payment just matched automatically and
        // the wait call will report it, so just show the message.
        setError(errorText(body, 'Could not accept the payment.'));
        return;
      }
      completePaid({
        amount: body?.amount ?? qrAmount ?? amount,
        payerName: '',
        requestId: requestIdRef.current,
        manual: true
      });
    } catch {
      // Server unreachable: still let the counter accept.
      acceptLocally();
    } finally {
      setIsClosing(false);
      setConfirmingAccept(false);
    }
  };

  const upiLink = buildUpiLink({
    amount: shownAmount,
    note: invoiceNumber
  });

  // ── Customer panel: send the amount while the QR is waiting, send 0 when it ends ──
  // (expired, error, cancelled or closed). Fire-and-forget: a failure here never
  // touches the payment itself. Must stay below `shownAmount` (used in the deps).
  useEffect(() => {
    if (!remoteId || phase !== 'waiting') return undefined;
    // The invoice number goes along so the panel's QR carries the same UPI note
    // (tn) as the QR in this window, which is what incoming payments are matched on.
    setDisplayAmount(remoteId, shownAmount, false, invoiceNumber);
    return () => {
      // When the payment succeeded the effect below sends "paid" instead of 0
      if (!paidFiredRef.current) setDisplayAmount(remoteId, 0, true);
    };
  }, [remoteId, phase, shownAmount, invoiceNumber]);

  // ── Customer panel: payment completed -> show the smiley there too ──
  // The panel clears itself when the POS closes this window (the cleanup sends 0).
  useEffect(() => {
    if (!remoteId || phase !== 'paid') return undefined;
    setDisplayPaid(remoteId);
    return () => { setDisplayAmount(remoteId, 0, true); };
  }, [remoteId, phase]);

  // ── COM port display (ESP32 over USB serial, see comDisplay.js) ──
  // The screen follows the payment:
  //   creating -> Pending          waiting  -> QR code
  //   paid     -> Success, then Welcome
  //   declined attempt -> Fail, then the QR again
  //   expired  -> Fail, then Welcome
  //   cancelled / window closed unpaid -> Cancel, then Welcome
  //   error    -> Welcome
  // The "then ..." timers live in comDisplay, so they still run after this
  // window has closed. Any newer screen replaces a pending one.
  const getComInfo = () => ({
    reference: requestIdRef.current || invoiceNumber || '',
    orderNumber: invoiceNumber || '',
    amount: shownAmount
  });
  const getComInfoRef = useRef(getComInfo);
  getComInfoRef.current = getComInfo;

  useEffect(() => {
    const info = getComInfoRef.current();
    if (phase === 'creating') comDisplay.showPending(info);
    else if (phase === 'waiting') comDisplay.showQr({ qrString: upiLink, amount: shownAmount });
    else if (phase === 'paid') comDisplay.showSuccessThenWelcome(info);
    else if (phase === 'expired') comDisplay.showFailThenWelcome(info);
    else if (phase === 'error') comDisplay.showWelcome();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, shownAmount, upiLink]);

  // A declined attempt: the QR is still valid, so the QR comes back after the fail screen.
  useEffect(() => {
    if (!failure || phase !== 'waiting') return;
    comDisplay.showFailThenQr(getComInfoRef.current(), { qrString: upiLink, amount: shownAmount });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failure]);

  // This window closes without a payment (Cancel, or closed by the POS): show the cancel screen.
  useEffect(() => () => {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    if (!paidFiredRef.current) comDisplay.showCancelThenWelcome(getComInfoRef.current());
  }, []);

  const progress = windowSeconds > 0 ? (secondsLeft / windowSeconds) * 100 : 0;
  const canAccept = phase !== 'paid';
  const timerBlock = (
    <>
      <div className={`uqr-timer${secondsLeft <= 30 ? ' uqr-timer--low' : ''}`}>
        {formatClock(secondsLeft)}
      </div>
      <div className="uqr-bar">
        <div className="uqr-bar-fill" style={{ width: `${progress}%` }} />
      </div>
    </>
  );

  // ── CUSTOMER DISPLAY: QR and result only, no buttons ──
  // Wide small screens (like a 5-inch 800x480): QR on the left, details on the
  // right. The QR is sized from the window so it always fits.
  const landscape = dispSize.w >= dispSize.h * 1.3;
  const qrSize = landscape
    ? Math.max(160, Math.min(dispSize.h - 40, Math.floor(dispSize.w * 0.5)))
    : Math.max(160, Math.min(dispSize.w - 60, Math.floor(dispSize.h * 0.5)));

  const customerInfo = (
    <>
      <div className="uqr-display-title">Scan to pay with UPI</div>
      <div className="uqr-display-amount">₹{shownAmount.toFixed(2)}</div>
      {invoiceNumber && <div className="uqr-invoice">Invoice {invoiceNumber}</div>}
    </>
  );

  const customerView = (
    <div
      className="uqr-display"
      onDoubleClick={(e) => e.currentTarget.ownerDocument.documentElement.requestFullscreen?.()}
    >
      {phase === 'waiting' ? (
        <div className={`uqr-display-card${landscape ? ' uqr-display-card--wide' : ''}`}>
          <div className="uqr-qr">
            <QRCodeSVG value={upiLink} size={qrSize} level="M" includeMargin />
          </div>
          <div className="uqr-display-info">
            {customerInfo}
            {timerBlock}
            {failure && <p className="uqr-error">Payment failed. Please try again.</p>}
            <p className="uqr-status">Open any UPI app and scan this code</p>
          </div>
        </div>
      ) : (
        <div className="uqr-display-card">
          {phase === 'paid' ? (
            <div className="uqr-paid">
              <div className="uqr-smiley" role="img" aria-label="Payment received">😊</div>
              <p className="uqr-status">Payment received. Thank you!</p>
            </div>
          ) : (
            <>
              {customerInfo}
              {(phase === 'creating' || phase === 'error') && (
                <p className="uqr-status">Please wait...</p>
              )}
              {phase === 'expired' && (
                <p className="uqr-status">This QR has expired. Please ask the cashier for a new one.</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );

  // ── Result card contents (operator panel) ──
  let paidCard = null;
  if (phase === 'paid' && result) {
    const paidAmount = result.receivedAmount ?? result.amount;
    const mismatch = result.amountMatches === false;
    const title = result.manual
      ? '✅ Payment accepted (manually)'
      : mismatch
        ? '⚠️ Payment accepted, amount differs'
        : '✅ Payment accepted';
    const status = result.manual
      ? 'Accepted by the cashier'
      : mismatch
        ? `Customer paid ${rupees(paidAmount)}, the QR was for ${rupees(result.amount)}`
        : 'Verified and matched to the invoice';
    paidCard = (
      <ResultCard
        tone={mismatch ? 'warning' : 'success'}
        title={title}
        rows={[
          ['Invoice', result.invoice],
          ['Name', result.payerName],
          ['Amount', rupees(paidAmount)],
          ['Time', formatDateTime(result.paidAt)],
          ['Status', status]
        ]}
      />
    );
  }

  const failureCard = failure && phase === 'waiting' ? (
    <ResultCard
      tone="danger"
      title="❌ Payment declined"
      onDismiss={() => setFailure(null)}
      rows={[
        ['Invoice', failure.invoice],
        ['Name', failure.name],
        ['Amount', failure.amount != null ? rupees(failure.amount) : ''],
        ['Time', formatDateTime(failure.at)],
        ['Status', `Declined / failed${failure.code ? ` (response code ${failure.code})` : ''}. The customer can try again with this QR.`]
      ]}
    />
  ) : null;

  // ── COM display controls: baud rate -> select port -> connect (same as the serial monitor page) ──
  const comControls = phase !== 'paid' && com.supported ? (
    <>
      <div
        className="uqr-note"
        style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}
      >
        <span>COM display:</span>
        <select
          value={com.baudRate}
          onChange={(e) => comDisplay.setBaud(e.target.value)}
          disabled={com.connected || com.connecting}
          aria-label="Baud rate"
        >
          {BAUD_RATES.map((b) => (
            <option key={b} value={b}>{b} baud</option>
          ))}
        </select>
        {com.connected ? (
          <button className="uqr-link" onClick={() => comDisplay.disconnect()}>
            Disconnect
          </button>
        ) : (
          <button className="uqr-link" onClick={() => comDisplay.connect()} disabled={com.connecting}>
            {com.connecting ? 'Connecting...' : 'Select port & connect'}
          </button>
        )}
      </div>
      {com.error && !com.connected && <p className="uqr-error">{com.error}</p>}
    </>
  ) : null;

  // ── OPERATOR PANEL: status, Accept, Cancel (and the QR when there is no display) ──
  const operatorPanel = (
    <div className="uqr-overlay">
      <div
        className="uqr-window"
        role="dialog"
        aria-modal="true"
        style={{ maxHeight: '95vh', overflowY: 'auto' }}
      >
        <div className="uqr-header">
          <h2>UPI Payment</h2>
        </div>

        <div className="uqr-amount">₹{shownAmount.toFixed(2)}</div>
        {invoiceNumber && <div className="uqr-invoice">Invoice {invoiceNumber}</div>}

        {phase === 'creating' && <p className="uqr-status">Creating QR code...</p>}

        {phase === 'waiting' && (
          <>
            {failureCard}
            {displayWin ? (
              <p className="uqr-note">The QR code is showing on the customer display.</p>
            ) : (
              <>
                <div className="uqr-qr">
                  <QRCodeSVG value={upiLink} size={260} level="M" includeMargin />
                </div>
                {(displayMode === MODES.WINDOW || displayMode === MODES.TAB) && (
                  <p className="uqr-note">No customer screen is connected, so the QR is shown here.</p>
                )}
                {remoteId && (
                  <p className="uqr-note">The QR is also being sent to customer panel "{remoteId}".</p>
                )}
              </>
            )}
            {com.connected && (
              <p className="uqr-note">The QR is also showing on the COM port display.</p>
            )}
            {timerBlock}
            <p className="uqr-status">Waiting for the customer to pay...</p>
          </>
        )}

        {phase === 'paid' && (
          <div className="uqr-paid">
            <div className="uqr-smiley" role="img" aria-label="Payment received">😊</div>
            {paidCard}
            <button className="uqr-button" onClick={() => onClose?.()}>
              Close
            </button>
          </div>
        )}

        {phase === 'expired' && (
          <div className="uqr-expired">
            {failureCard}
            <p className="uqr-status">The time ran out and no payment was received.</p>
            <button className="uqr-button" onClick={() => setAttempt((a) => a + 1)}>
              Generate new QR
            </button>
          </div>
        )}

        {phase === 'error' && (
          <div className="uqr-expired">
            <p className="uqr-error">{error}</p>
            <button className="uqr-button" onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </button>
          </div>
        )}

        {(phase === 'waiting' || phase === 'expired') && error && <p className="uqr-error">{error}</p>}

        {phase !== 'paid' && !displayWin && (displayMode === MODES.WINDOW || displayMode === MODES.TAB) && (
          <button className="uqr-link" onClick={openDisplay}>
            Open customer display
          </button>
        )}

        {/* Same steps as the serial monitor page: choose the baud rate, choose the COM port, connect.
            After the first time the chosen port reconnects by itself. */}
        {comControls}

        {/* Accept / Cancel stay pinned at the bottom so they are always visible */}
        {phase !== 'paid' && (
        <div style={{ position: 'sticky', bottom: 0, background: '#fff', paddingTop: 8, marginTop: 8 }}>
        {canAccept && (
          confirmingAccept ? (
            <div className="uqr-accept-confirm">
              <p className="uqr-status">Have you received ₹{shownAmount.toFixed(2)}?</p>
              <div className="uqr-actions">
                <button className="uqr-cancel" onClick={() => setConfirmingAccept(false)} disabled={isClosing}>
                  No
                </button>
                <button className="uqr-accept" onClick={handleAccept} disabled={isClosing}>
                  {isClosing ? 'Accepting...' : 'Yes, accept'}
                </button>
              </div>
            </div>
          ) : (
            <button className="uqr-accept" onClick={() => setConfirmingAccept(true)} disabled={isClosing}>
              Accept payment
            </button>
          )
        )}

        {phase !== 'paid' && (
          <button className="uqr-cancel" onClick={handleClose} disabled={isClosing}>
            {isClosing ? 'Please wait...' : 'Cancel payment'}
          </button>
        )}
        </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {operatorPanel}
      {displayWin && portalEl ? createPortal(customerView, portalEl) : null}
    </>
  );
}

export default UpiQrPayment;