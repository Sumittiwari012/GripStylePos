import React, { useEffect, useRef, useState } from 'react';
import UpiQrPayment from './upiQrPayment';
import CustomerDisplaySettings from './CustomerDisplaySettings';
import {
  loadSettings,
  describeSettings,
  openCustomerWindow,
  warmScreenCache
} from './customerDisplay';
import { comDisplay, useComDisplay, BAUD_RATES } from './comDisplay';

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

  // Where the QR is shown (saved on this computer, see CustomerDisplaySettings)
  const [displayCfg, setDisplayCfg] = useState(() => loadSettings());
  const [showDisplaySettings, setShowDisplaySettings] = useState(false);

  // COM port display (ESP32 over USB serial)
  const com = useComDisplay();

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
    <div style={styles.overlay}>
      <div style={styles.modalWindow}>
        <button style={styles.closeButton} onClick={onClose}>&times;</button>

        <h2 style={styles.title}>Payment — #{invoiceNumber}</h2>

        <div style={styles.amountSummary}>
          <div style={styles.amountRow}>
            <span>Payable Amount:</span>
            <strong>₹{payableAmount.toFixed(2)}</strong>
          </div>
          <div style={styles.amountRow}>
            <span>Paid:</span>
            <span>₹{amountPaid.toFixed(2)}</span>
          </div>
          {walletBalance > 0 && (
            <div style={styles.amountRow}>
              <span>Wallet Available:</span>
              <span>₹{walletRemaining.toFixed(2)}</span>
            </div>
          )}
          <div style={{ ...styles.amountRow, ...styles.remainingRow }}>
            <span>Remaining:</span>
            <strong style={{ color: isFullyPaid ? '#28a745' : '#dc3545' }}>
              ₹{remaining.toFixed(2)}
            </strong>
          </div>
        </div>

        {!isFullyPaid && (
          <div style={styles.entryForm}>
            <div style={styles.methodRow}>
              {PAYMENT_METHODS.map((m) => {
                const isWalletDisabled = m === 'WALLET' && walletRemaining <= 0.001;
                return (
                  <button
                    key={m}
                    onClick={() => handleSelectMethod(m)}
                    disabled={isWalletDisabled}
                    style={{
                      ...styles.methodButton,
                      ...(method === m ? styles.methodButtonActive : {}),
                      ...(isWalletDisabled ? styles.methodButtonDisabled : {}),
                    }}
                  >
                    {m === 'WALLET' ? `WALLET (₹${walletRemaining.toFixed(2)})` : m}
                  </button>
                );
              })}
            </div>

            {method === 'Cash' && (
              <label style={styles.fieldLabel}>
                Cash received from customer (₹)
                <input
                  type="number"
                  min="0"
                  placeholder="e.g. 500 (leave blank if exact)"
                  value={cashReceived}
                  onChange={(e) => { setCashReceived(e.target.value); setError(''); }}
                  style={styles.amountInput}
                />
              </label>
            )}

            {method === 'Cash' && <span style={styles.fieldLabel}>Amount to deduct from bill (₹)</span>}

            <div style={styles.inputRow}>
              {isAutoAmount ? (
                // Card / UPI: the remaining amount, filled in automatically (not editable)
                <input
                  type="text"
                  value={remainingRounded.toFixed(2)}
                  readOnly
                  tabIndex={-1}
                  title="The remaining amount is used automatically"
                  style={{ ...styles.amountInput, ...styles.amountInputLocked }}
                />
              ) : (
                // Cash / WALLET: starts with the remaining amount, can be edited
                <input
                  type="number"
                  placeholder="Amount"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  style={styles.amountInput}
                />
              )}
              {!isAutoAmount && (
                <button onClick={handlePayFull} style={styles.fullButton}>Pay Full</button>
              )}
              <button onClick={handleAddPayment} style={styles.addButton} disabled={otpSending}>
                {otpSending && method === 'WALLET' ? 'Sending OTP...' : 'Pay'}
              </button>
            </div>

            {cashChange != null && (
              <div style={{ ...styles.changeRow, color: cashChange < 0 ? '#dc3545' : '#155724' }}>
                <span>{cashChange < 0 ? 'Short by:' : 'Change to return:'}</span>
                <strong>₹{Math.abs(cashChange).toFixed(2)}</strong>
              </div>
            )}

            {isAutoAmount && (
              <p style={styles.autoHint}>
                {method === 'UPI'
                  ? `Pay shows the QR for the remaining ₹${remainingRounded.toFixed(2)}.`
                  : `Card collects the full remaining ₹${remainingRounded.toFixed(2)}.`}
              </p>
            )}

            {method === 'UPI' && (
              <div style={styles.displayRow}>
                <span>
                  Customer display: <strong>{describeSettings(displayCfg)}</strong>
                </span>
                <button onClick={() => setShowDisplaySettings(true)} style={styles.fullButton}>
                  Change
                </button>
              </div>
            )}

            {method === 'UPI' && com.supported && (
              <div style={styles.displayRow}>
                <span>
                  COM display:{' '}
                  <strong style={{ color: com.connected ? '#28a745' : '#dc3545' }}>
                    {com.connected ? 'Connected' : com.connecting ? 'Connecting…' : 'Not connected'}
                  </strong>
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <select
                    value={com.baudRate ?? com.baud}
                    onChange={(e) => comDisplay.setBaud(e.target.value)}
                    disabled={com.connected || com.connecting}
                    title="Baud rate (can only be changed while disconnected)"
                    style={styles.baudSelect}
                  >
                    {BAUD_RATES.map((b) => (
                      <option key={b} value={b}>{b} baud</option>
                    ))}
                  </select>
                  {com.connected ? (
                    <button onClick={() => comDisplay.disconnect()} style={styles.fullButton}>
                      Disconnect
                    </button>
                  ) : (
                    <button
                      onClick={() => comDisplay.connect()}
                      style={styles.fullButton}
                      disabled={com.connecting}
                    >
                      Connect
                    </button>
                  )}
                </span>
              </div>
            )}

            {method === 'UPI' && com.supported && com.error && !com.connected && (
              <p style={styles.errorText}>COM display: {com.error}</p>
            )}

            {error && <p style={styles.errorText}>{error}</p>}
          </div>
        )}

        {payments.length > 0 && (
          <div style={styles.paymentsList}>
            <h3 style={styles.subTitle}>Payments Made</h3>
            {payments.map((p, i) => (
              <div key={i} style={styles.paymentRow}>
                <span>
                  {p.method}
                  {p.change > 0 && (
                    <small style={styles.paymentNote}>
                      Received ₹{p.received.toFixed(2)} · Change ₹{p.change.toFixed(2)}
                    </small>
                  )}
                </span>
                <span>₹{p.amount.toFixed(2)}</span>
                <button onClick={() => handleRemovePayment(i)} style={styles.removeButton}>&times;</button>
              </div>
            ))}
          </div>
        )}

        <button
          style={{
            ...styles.confirmButton,
            backgroundColor: isFullyPaid ? '#28a745' : '#6c757d',
            opacity: isSubmitting ? 0.7 : 1,
          }}
          onClick={handleConfirm}
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Processing...' : isFullyPaid ? 'Confirm Payment' : 'Save & Close (Continue Later)'}
        </button>
      </div>

      {otpModalOpen && (
        <div style={styles.otpOverlay}>
          <div style={styles.otpWindow}>
            <button style={styles.closeButton} onClick={handleCancelOtp}>&times;</button>
            <h3 style={styles.title}>Verify OTP</h3>
            <p style={styles.otpHint}>
              An OTP was sent to the customer's WhatsApp for invoice #{invoiceNumber}.
              Enter it below to confirm the wallet payment of ₹{pendingWalletAmount?.toFixed(2)}.
            </p>
            <input
              type="text"
              inputMode="numeric"
              placeholder="Enter 4-digit OTP"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              style={styles.amountInput}
              maxLength={4}
              autoFocus
            />
            {otpError && <p style={styles.errorText}>{otpError}</p>}
            <div style={styles.otpButtonRow}>
              <button onClick={handleCancelOtp} style={styles.fullButton} disabled={otpVerifying}>
                Cancel
              </button>
              <button onClick={handleVerifyOtp} style={styles.addButton} disabled={otpVerifying}>
                {otpVerifying ? 'Checking...' : 'Check'}
              </button>
            </div>
          </div>
        </div>
      )}

      {changeDue && (
        <div style={styles.otpOverlay}>
          <div style={{ ...styles.otpWindow, textAlign: 'center' }}>
            <h3 style={styles.title}>Return change</h3>
            <div style={styles.changeBig}>₹{changeDue.change.toFixed(2)}</div>
            <p style={styles.otpHint}>
              Received ₹{changeDue.received.toFixed(2)} − cash payment ₹{changeDue.amount.toFixed(2)}
              <br />
              Bill remaining: ₹{remaining.toFixed(2)}
            </p>
            <button onClick={() => setChangeDue(null)} style={styles.addButton} autoFocus>
              Change returned
            </button>
          </div>
        </div>
      )}

      {showDisplaySettings && (
        <CustomerDisplaySettings
          onClose={() => setShowDisplaySettings(false)}
          onSaved={() => setDisplayCfg(loadSettings())}
        />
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

const styles = {
  overlay: {
    position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
    backgroundColor: 'rgba(0, 0, 0, 0.5)', display: 'flex',
    justifyContent: 'center', alignItems: 'center', zIndex: 1000,
  },
  modalWindow: {
    backgroundColor: '#fff', padding: '30px', borderRadius: '8px',
    width: '90%', maxWidth: '420px', boxShadow: '0 4px 15px rgba(0, 0, 0, 0.2)',
    position: 'relative',
  },
  otpOverlay: {
    position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
    backgroundColor: 'rgba(0, 0, 0, 0.6)', display: 'flex',
    justifyContent: 'center', alignItems: 'center', zIndex: 1100,
  },
  otpWindow: {
    backgroundColor: '#fff', padding: '25px', borderRadius: '8px',
    width: '90%', maxWidth: '340px', boxShadow: '0 4px 15px rgba(0, 0, 0, 0.25)',
    position: 'relative',
  },
  otpHint: { fontSize: '0.85rem', color: '#555', margin: '0 0 15px 0', lineHeight: 1.4 },
  otpButtonRow: { display: 'flex', gap: '8px', marginTop: '12px' },
  closeButton: {
    position: 'absolute', top: '15px', right: '15px', background: 'none',
    border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: '#666', lineHeight: '1',
  },
  title: { margin: '0 0 20px 0', fontSize: '1.3rem', color: '#333' },
  subTitle: { margin: '15px 0 8px 0', fontSize: '1rem', color: '#333' },
  amountSummary: {
    backgroundColor: '#f8f9fa', borderRadius: '6px', padding: '12px', marginBottom: '15px',
  },
  amountRow: {
    display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem',
    color: '#555', marginBottom: '6px',
  },
  remainingRow: {
    borderTop: '1px dashed #ccc', paddingTop: '6px', marginBottom: 0, fontSize: '1rem',
  },
  entryForm: { display: 'flex', flexDirection: 'column', gap: '10px' },
  methodRow: { display: 'flex', gap: '8px', flexWrap: 'wrap' },
  methodButton: {
    padding: '8px 14px', border: '1px solid #ccc', borderRadius: '20px',
    backgroundColor: '#fff', cursor: 'pointer', fontSize: '0.85rem',
  },
  methodButtonActive: {
    backgroundColor: '#007bff', color: '#fff', borderColor: '#007bff',
  },
  methodButtonDisabled: {
    opacity: 0.5, cursor: 'not-allowed',
  },
  inputRow: { display: 'flex', gap: '8px' },
  displayRow: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
    fontSize: '0.8rem', color: '#555',
  },
  baudSelect: {
    padding: '8px 6px', border: '1px solid #ccc', borderRadius: '4px',
    fontSize: '0.8rem', backgroundColor: '#fff',
  },
  amountInput: {
    flex: 1, padding: '10px', border: '1px solid #ccc', borderRadius: '4px', fontSize: '1rem',
  },
  amountInputLocked: {
    backgroundColor: '#f1f3f5', color: '#333', cursor: 'not-allowed', fontWeight: 'bold',
  },
  autoHint: { margin: 0, fontSize: '0.8rem', color: '#6c757d' },
  fullButton: {
    padding: '10px 12px', backgroundColor: '#eee', border: '1px solid #ccc',
    borderRadius: '4px', cursor: 'pointer', fontSize: '0.85rem', whiteSpace: 'nowrap',
  },
  addButton: {
    padding: '10px 16px', backgroundColor: '#28a745', color: '#fff',
    border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold',
  },
  fieldLabel: {
    display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.8rem', color: '#555',
  },
  changeRow: {
    display: 'flex', justifyContent: 'space-between', padding: '8px 10px',
    backgroundColor: '#f8f9fa', borderRadius: '4px', fontSize: '1rem',
  },
  changeBig: { fontSize: '2.2rem', fontWeight: 'bold', color: '#28a745', marginBottom: '10px' },
  paymentNote: { display: 'block', color: '#6c757d', fontSize: '0.75rem' },
  errorText: { color: '#dc3545', fontSize: '0.85rem', margin: 0 },
  paymentsList: { marginTop: '10px' },
  paymentRow: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    padding: '8px 10px', backgroundColor: '#fafafa', borderRadius: '4px', marginBottom: '6px',
    fontSize: '0.9rem',
  },
  removeButton: {
    background: 'none', border: 'none', color: '#dc3545', fontSize: '1.1rem', cursor: 'pointer',
  },
  confirmButton: {
    marginTop: '15px', width: '100%', padding: '12px', color: '#fff',
    border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '1rem',
  },
};

export default Payment;