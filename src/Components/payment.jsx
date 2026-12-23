import React, { useEffect, useRef, useState } from 'react';
import UpiQrPayment from './upiQrPayment';
import {
  openCustomerWindow,
  warmScreenCache
} from './customerDisplay';
import { comDisplay, useComDisplay } from './comDisplay';
import './payment.css';

const PAYMENT_METHODS = ['Cash', 'Card', 'UPI', 'WALLET'];

// Card and UPI always collect exactly what is still owed: the amount is filled in
// automatically and cannot be edited. Cash and WALLET start with the remaining
// amount filled in, but the person can change it (partial payment).
const AUTO_AMOUNT_METHODS = ['Card', 'UPI'];

// Adjust this if your API is hosted elsewhere / behind a different base path.
const API_BASE = 'https://gripstyleapi.runasp.net/api/OtpChecker';

function Payment({
  invoiceNumber,
  payableAmount,
  walletBalance = 0,
  customerPhone, // required for the WalletOtp endpoint
  upiGatewayId, // optional: id of the registered UPI phone; falls back to localStorage 'upiGatewayId'
  existingPayments = [],
  onUpdatePayments,
  onComplete,
  onClose,
  isSubmitting = false,
}) {
  const [payments, setPayments] = useState(existingPayments);
  const [method, setMethod] = useState(PAYMENT_METHODS[0]);
  const [amountInput, setAmountInput] = useState('');
  const [error, setError] = useState('');

  // ── Cash: the note(s) the customer hands over, kept apart from the amount deducted ──
  const [cashReceived, setCashReceived] = useState('');
  const [changeDue, setChangeDue] = useState(null); // { received, amount, change } while the popup is open

  // ── UPI QR: holds the amount being collected while the QR is open ──
  const [upiAmount, setUpiAmount] = useState(null);
  // The customer display window (QR only). null = no customer display: the QR
  // then shows in the operator panel
  const [upiWindow, setUpiWindow] = useState(null);
  const upiWindowRef = useRef(null);

  // Auto-save: only after a payment was added in this window (never when a bill that is
  // already fully paid is merely opened), and only once.
  const paidThisSessionRef = useRef(false);
  const autoSavedRef = useRef(false);

  // COM port display (ESP32 over USB serial)
  const com = useComDisplay();
  // Set from "Display settings" on the top bar
  const requireCom = localStorage.getItem('upiRequireCom') === 'true';

  // Lets "is the customer screen still connected?" be answered instantly at click time
  useEffect(() => { warmScreenCache(); }, []);

  // Re-open the COM display approved earlier, no click needed
  useEffect(() => { comDisplay.autoConnect?.(); }, []);

  const closeUpi = () => {
    try { upiWindowRef.current?.close(); } catch { /* already closed */ }
    upiWindowRef.current = null;
    setUpiWindow(null);
    setUpiAmount(null);
  };

  // If this payment window goes away, don't leave the customer display open
  useEffect(() => () => {
    try { upiWindowRef.current?.close(); } catch { /* ignore */ }
  }, []);

  // ── OTP flow state ──
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [pendingWalletAmount, setPendingWalletAmount] = useState(null);
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpSending, setOtpSending] = useState(false); // RecordOtp in flight
  const [otpVerifying, setOtpVerifying] = useState(false); // VerifyOtp in flight

  const amountPaid = payments.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(payableAmount - amountPaid, 0);
  const isFullyPaid = remaining <= 0.001; // float-safe check

  const walletUsed = payments
    .filter((p) => p.method === 'WALLET')
    .reduce((sum, p) => sum + p.amount, 0);
  const walletRemaining = Math.max(walletBalance - walletUsed, 0);

  const isAutoAmount = AUTO_AMOUNT_METHODS.includes(method);

  // Cash: change = cash received - amount deducted from the bill (NOT - bill total).
  // Example: bill 499, received 500, deduct 200 -> return 300, remaining 299.
  const cashChange =
    method === 'Cash' && cashReceived !== '' && Number(amountInput) > 0
      ? Math.round((Number(cashReceived) - Number(amountInput)) * 100) / 100
      : null;

  // Remaining amount rounded to 2 decimals (what Card / UPI collect)
  const remainingRounded = Math.round(remaining * 100) / 100;

  // The amount a method starts with: everything still owed, and for the wallet
  // no more than the wallet balance that is left.
  const defaultAmountFor = (m) => {
    const cap = m === 'WALLET' ? Math.min(remaining, walletRemaining) : remaining;
    return cap > 0.001 ? cap.toFixed(2) : '';
  };

  // Cash and WALLET: (re)load the remaining amount whenever the method is picked or
  // the balance changes (a payment was added or removed). The person can then edit it.
  // Card and UPI do not use the input: they take the remaining amount directly.
  useEffect(() => {
    if (!AUTO_AMOUNT_METHODS.includes(method)) {
      setAmountInput(defaultAmountFor(method));
    }
    setCashReceived('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, remaining, walletRemaining]);

  // Nothing left to pay -> save the bill by itself. For UPI this waits until the cashier
  // has closed the QR / result window, so the customer still sees "Payment received".
  // For cash it waits until the cashier has confirmed the change was returned.
  useEffect(() => {
    if (!paidThisSessionRef.current || autoSavedRef.current) return;
    if (!isFullyPaid || upiAmount != null || otpModalOpen || changeDue || isSubmitting) return;
    autoSavedRef.current = true;
    onComplete();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullyPaid, upiAmount, otpModalOpen, changeDue, isSubmitting]);

  const getCounterId = () => {
    // Adjust the key/source here to match however you store the logged-in counter.
    const raw = localStorage.getItem('counterId');
    const id = raw ? parseInt(raw, 10) : NaN;
    return Number.isNaN(id) ? null : id;
  };

  const handleSelectMethod = (m) => {
    setMethod(m);   // the effect above loads the starting amount for Cash / WALLET
    setError('');
  };

  // payMethod is explicit because the UPI callback can fire after the user
  // has switched the selected method.
  const commitPayment = (amt, payMethod = method, extra = {}) => {
    paidThisSessionRef.current = true;
    const newPayments = [...payments, { method: payMethod, amount: amt, paidAt: new Date().toISOString(), ...extra }];
    setPayments(newPayments);
    onUpdatePayments(newPayments); // persist to parent's in-memory store, keyed by invoice
  };

  const validateAmount = (amt) => {
    if (!amt || amt <= 0) {
      return 'Enter a valid amount.';
    }
    if (amt > remaining + 0.001) {
      return `Amount exceeds remaining balance of ₹${remaining.toFixed(2)}.`;
    }
    if (method === 'WALLET' && amt > walletRemaining + 0.001) {
      return `Amount exceeds available wallet balance of ₹${walletRemaining.toFixed(2)}.`;
    }
    return '';
  };

  // ── Kicks off WalletOtp, then opens the OTP entry modal ──
  const startWalletOtpFlow = async (amt) => {
    const counterId = getCounterId();
    if (counterId == null) {
      setError('Could not determine counter ID. Please log in again.');
      return;
    }
    if (!customerPhone) {
      setError('No phone number on file for this customer — cannot send wallet OTP.');
      return;
    }

    setOtpSending(true);
    setError('');

    try {
      const response = await fetch(`${API_BASE}/WalletOtp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          counterId,
          phoneNumber: customerPhone,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data?.message || 'Failed to send OTP. Please try again.');
        return;
      }

      setPendingWalletAmount(amt);
      setOtpInput('');
      setOtpError('');
      setOtpModalOpen(true);
    } catch (err) {
      setError('Network error while sending OTP. Please try again.');
    } finally {
      setOtpSending(false);
    }
  };

  const handleAddPayment = () => {
    // Card / UPI always take what is still owed; Cash / WALLET take the (editable) input.
    const amt = isAutoAmount ? remainingRounded : Number(amountInput);
    const validationError = validateAmount(amt);
    setError(validationError);
    if (validationError) return;

    if (method === 'WALLET') {
      // Don't add the payment yet — first confirm the customer's identity via OTP.
      startWalletOtpFlow(amt);
      return;
    }

    if (method === 'UPI') {
      if (requireCom && !com.connected) return;
      // Don't add the payment yet — show the QR. The payment is only added once
      // the money has arrived or the operator presses Accept (see onPaid below).
      //
      // The customer display must be opened directly inside this click handler,
      // otherwise pop-up blockers stop it. openCustomerWindow() follows the saved
      // setting and returns null when there is nothing to open (this-screen-only
      // mode, customer screen not connected, pop-up blocked). In that case the QR
      // is shown in the operator panel and the payment is accepted from there.
      const win = openCustomerWindow();
      upiWindowRef.current = win;
      setUpiWindow(win);
      // UPI carries 2 decimals only, so round before showing the QR.
      setUpiAmount(Math.round(amt * 100) / 100);
      return;
    }

    if (method === 'Cash') {
      // Blank "cash received" means the customer gave the exact amount.
      const received = cashReceived === '' ? amt : Number(cashReceived);
      if (received < amt - 0.001) {
        setError(`Cash received (₹${received.toFixed(2)}) is less than the cash amount (₹${amt.toFixed(2)}).`);
        return;
      }
      const change = Math.round((received - amt) * 100) / 100;
      commitPayment(amt, 'Cash', { received, change });
      setCashReceived(''); // needed when the same amount is left to pay again
      if (change > 0) setChangeDue({ received, amount: amt, change });
      return;
    }

    commitPayment(amt);
  };

  const handleVerifyOtp = async () => {
    const counterId = getCounterId();
    const otpVal = Number(otpInput);

    if (!otpVal || otpInput.trim().length === 0) {
      setOtpError('Enter the OTP sent to the customer.');
      return;
    }
    if (counterId == null) {
      setOtpError('Could not determine counter ID. Please log in again.');
      return;
    }

    setOtpVerifying(true);
    setOtpError('');

    try {
      const response = await fetch(`${API_BASE}/VerifyOtp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          counterId,
          otpVal,
          // WalletOtp hardcodes "NEW" as the InvoiceNumber on the record it saves —
          // VerifyOtp must be sent the same value to find a match. If the backend is
          // later updated to store the real invoice number instead, swap this back to `invoiceNumber`.
          invoiceNumber: 'NEW',
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setOtpError(data?.message || 'Invalid OTP. Please try again.');
        return;
      }

      // OTP verified — now actually add the wallet payment.
      commitPayment(pendingWalletAmount, 'WALLET');
      setOtpModalOpen(false);
      setPendingWalletAmount(null);
      setOtpInput('');
    } catch (err) {
      setOtpError('Network error while verifying OTP. Please try again.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleCancelOtp = () => {
    setOtpModalOpen(false);
    setPendingWalletAmount(null);
    setOtpInput('');
    setOtpError('');
  };

  // Cash / WALLET: put the full remaining amount back after the person edited it
  const handlePayFull = () => {
    setAmountInput(defaultAmountFor(method));
  };

  const handleRemovePayment = (index) => {
    autoSavedRef.current = false;   // the bill is not complete any more
    const newPayments = payments.filter((_, i) => i !== index);
    setPayments(newPayments);
    onUpdatePayments(newPayments);
  };

  const handleConfirm = () => {
    if (isFullyPaid) {
      onComplete();
    } else {
      onClose(); // partial payment — keep progress in memory, close for now
    }
  };

  return (
    <div className="pm pm-overlay">
      <div className="pm-window">
        <button className="pm-close" onClick={onClose}>&times;</button>

        <h2 className="pm-title">Payment — #{invoiceNumber}</h2>

        <div className="pm-summary">
          <div className="pm-row">
            <span>Payable Amount:</span>
            <strong>₹{payableAmount.toFixed(2)}</strong>
          </div>
          <div className="pm-row">
            <span>Paid:</span>
            <span>₹{amountPaid.toFixed(2)}</span>
          </div>
          {walletBalance > 0 && (
            <div className="pm-row">
              <span>Wallet Available:</span>
              <span>₹{walletRemaining.toFixed(2)}</span>
            </div>
          )}
          <div className="pm-row pm-remaining">
            <span>Remaining:</span>
            <strong className={isFullyPaid ? 'pm-ok' : 'pm-bad'}>
              ₹{remaining.toFixed(2)}
            </strong>
          </div>
        </div>

        {!isFullyPaid && (
          <div className="pm-form">
            <div className="pm-methods">
              {PAYMENT_METHODS.map((m) => {
                const isWalletDisabled = m === 'WALLET' && walletRemaining <= 0.001;
                return (
                  <button
                    key={m}
                    onClick={() => handleSelectMethod(m)}
                    disabled={isWalletDisabled}
                    type="button"
                    className="pm-method"
                    aria-pressed={method === m}
                  >
                    <i aria-hidden="true">{{ Cash: '💵', Card: '💳', UPI: '📱', WALLET: '👛' }[m]}</i>
                    {m === 'WALLET' ? 'Wallet' : m}
                    {m === 'WALLET' && <small>₹{walletRemaining.toFixed(2)}</small>}
                  </button>
                );
              })}
            </div>

            {method === 'Cash' && (
              <label className="pm-label">
                Cash received from customer (₹)
                <input
                  type="number"
                  min="0"
                  placeholder="e.g. 500 (leave blank if exact)"
                  value={cashReceived}
                  onChange={(e) => { setCashReceived(e.target.value); setError(''); }}
                  className="pm-input"
                />
              </label>
            )}

            {method === 'Cash' && <span className="pm-label">Amount to deduct from bill (₹)</span>}

            <div className="pm-inline">
              {isAutoAmount ? (
                // Card / UPI: the remaining amount, filled in automatically (not editable)
                <input
                  type="text"
                  value={remainingRounded.toFixed(2)}
                  readOnly
                  tabIndex={-1}
                  title="The remaining amount is used automatically"
                  className="pm-input pm-locked"
                />
              ) : (
                // Cash / WALLET: starts with the remaining amount, can be edited
                <input
                  type="number"
                  placeholder="Amount"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="pm-input"
                />
              )}
              {!isAutoAmount && (
                <button onClick={handlePayFull} className="pm-secondary">Pay Full</button>
              )}
              <button onClick={handleAddPayment} className="pm-primary" disabled={otpSending || (method === 'UPI' && requireCom && !com.connected)}>
                {otpSending && method === 'WALLET' ? 'Sending OTP...' : 'Pay'}
              </button>
            </div>

            {cashChange != null && (
              <div className={`pm-change ${cashChange < 0 ? 'pm-bad' : 'pm-ok'}`}>
                <span>{cashChange < 0 ? 'Short by:' : 'Change to return:'}</span>
                <strong>₹{Math.abs(cashChange).toFixed(2)}</strong>
              </div>
            )}

            {isAutoAmount && (
              <p className="pm-hint">
                {method === 'UPI'
                  ? `Pay shows the QR for the remaining ₹${remainingRounded.toFixed(2)}.`
                  : `Card collects the full remaining ₹${remainingRounded.toFixed(2)}.`}
              </p>
            )}

            {method === 'UPI' && requireCom && !com.connected && (
              <p className="pm-error">
                UPI is blocked: the COM display is not connected. Close this window, connect it
                in Display settings, then open payment again.
              </p>
            )}

            {error && <p className="pm-error">{error}</p>}
          </div>
        )}

        {payments.length > 0 && (
          <div className="pm-list">
            <h3 className="pm-sub">Payments Made</h3>
            {payments.map((p, i) => (
              <div key={i} className="pm-paid">
                <span>
                  {p.method}
                  {p.change > 0 && (
                    <small className="pm-note">
                      Received ₹{p.received.toFixed(2)} · Change ₹{p.change.toFixed(2)}
                    </small>
                  )}
                </span>
                <span>₹{p.amount.toFixed(2)}</span>
                <button onClick={() => handleRemovePayment(i)} className="pm-remove">&times;</button>
              </div>
            ))}
          </div>
        )}

        <button
          className={`pm-confirm${isFullyPaid ? ' pm-confirm--ready' : ''}`}
          onClick={handleConfirm}
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Processing...' : isFullyPaid ? 'Confirm Payment' : 'Save & Close (Continue Later)'}
        </button>
      </div>

      {otpModalOpen && (
        <div className="pm pm-overlay pm-overlay--top">
          <div className="pm-window pm-window--small">
            <button className="pm-close" onClick={handleCancelOtp}>&times;</button>
            <h3 className="pm-title">Verify OTP</h3>
            <p className="pm-hint">
              An OTP was sent to the customer's WhatsApp for invoice #{invoiceNumber}.
              Enter it below to confirm the wallet payment of ₹{pendingWalletAmount?.toFixed(2)}.
            </p>
            <input
              type="text"
              inputMode="numeric"
              placeholder="Enter 4-digit OTP"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              className="pm-input"
              maxLength={4}
              autoFocus
            />
            {otpError && <p className="pm-error">{otpError}</p>}
            <div className="pm-inline pm-end">
              <button onClick={handleCancelOtp} className="pm-secondary" disabled={otpVerifying}>
                Cancel
              </button>
              <button onClick={handleVerifyOtp} className="pm-primary" disabled={otpVerifying}>
                {otpVerifying ? 'Checking...' : 'Check'}
              </button>
            </div>
          </div>
        </div>
      )}

      {changeDue && (
        <div className="pm pm-overlay pm-overlay--top">
          <div className="pm-window pm-window--small pm-center">
            <h3 className="pm-title">Return change</h3>
            <div className="pm-big">₹{changeDue.change.toFixed(2)}</div>
            <p className="pm-hint">
              Received ₹{changeDue.received.toFixed(2)} − cash payment ₹{changeDue.amount.toFixed(2)}
              <br />
              Bill remaining: ₹{remaining.toFixed(2)}
            </p>
            <button onClick={() => setChangeDue(null)} className="pm-primary" autoFocus>
              Change returned
            </button>
          </div>
        </div>
      )}

      {upiAmount != null && (
        <UpiQrPayment
          amount={upiAmount}
          invoiceNumber={invoiceNumber}
          gatewayId={upiGatewayId}
          targetWindow={upiWindow}
          onDisplayWindowChange={(win) => { upiWindowRef.current = win; }}
          onPaid={({ amount }) => commitPayment(Number(amount), 'UPI')}
          onClose={closeUpi}
        />
      )}
    </div>
  );
}

export default Payment;