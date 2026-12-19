// comDisplay.js
// Drives the ESP32 payment display over USB serial (Web Serial: Chrome / Edge,
// https:// or http://localhost, or the Merchant Hub desktop app). The commands are
// the same ones the serial monitor page sends, one text line each, ending with a
// line feed:
//
//   WelcomeScreen**<upiId>
//   DisplayQRCodeScreen**<qrString>**<amount>**<upiId>
//   DisplaySuccessQRCodeScreen**<reference>**<order>**<DD-MM-YYYY>**<amount>
//   DisplayFailQRCodeScreen**<reference>**<order>**<DD-MM-YYYY>**<amount>
//   DisplayCancelQRCodeScreen**<reference>**<order>**<DD-MM-YYYY>**<amount>
//   DisplayPendingQRCodeScreen**<reference>**<order>**<DD-MM-YYYY>**<amount>
//
// Serial settings: baud rate chosen with comDisplay.setBaud() (default 921600,
// remembered), 8 data bits, no parity, 1 stop bit, no flow control.
//
// Same flow as the serial monitor page:
//   1) choose the baud rate (while disconnected)
//   2) comDisplay.connect() from a click -> the port list opens (browser dialog,
//      or the Merchant Hub port picker) and you choose the COM port
//   3) after that the port is remembered and reconnects by itself on load and
//      when the cable is plugged back in.

import { useEffect, useState } from 'react';

const hasSerial = typeof navigator !== 'undefined' && 'serial' in navigator;

export const BAUD_RATES = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];

const savedBaud = (() => {
  try { return Number(localStorage.getItem('comBaud')) || 0; } catch { return 0; }
})();

const config = {
  upiId: '',            // set once with comDisplay.configure({ upiId })
  baudRate: savedBaud || 921600,
  successMs: 5000,      // how long the success screen stays before the welcome screen
  failMs: 4000,         // how long the fail screen stays
  cancelMs: 3000        // how long the cancel screen stays
};

// The ESP32 usually restarts when the port is opened (boot takes 2-3 s).
// Wait before the first command.
const OPEN_SETTLE_MS = 3000;

const state = {
  supported: hasSerial,
  connected: false,
  connecting: false,
  error: '',
  baudRate: config.baudRate
};
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn({ ...state }));

const encoder = new TextEncoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let port = null;
let writer = null;
let reader = null;
let keepReading = false;
let queue = Promise.resolve();   // writes go out one after another
let lastLine = '';               // the screen that should be showing (replayed after a reconnect)
let timer = null;                // "go back to the next screen" timer

// ── Text helpers ──────────────────────────────────────────────────────

// The device splits a command on "**", so a value must never contain it or a line break.
const clean = (v) =>
  String(v ?? '').replace(/[\r\n]+/g, ' ').replace(/\*{2,}/g, '*').trim();

const pad = (n) => String(n).padStart(2, '0');

// DD-MM-YYYY, like the serial monitor page
const today = () => {
  const d = new Date();
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
};

const formatAmount = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
};

const welcomeLine = () => `WelcomeScreen**${clean(config.upiId)}`;

const qrLine = ({ qrString, amount }) =>
  `DisplayQRCodeScreen**${clean(qrString)}**${formatAmount(amount)}**${clean(config.upiId)}`;

const statusLine = (name, { reference, orderNumber, amount, date } = {}) =>
  `${name}**${clean(reference)}**${clean(orderNumber)}**${clean(date) || today()}**${formatAmount(amount)}`;

// ── Writing ───────────────────────────────────────────────────────────

function send(line) {
  lastLine = line;
  if (!writer) return Promise.resolve(false);
  const w = writer;
  const job = queue.then(async () => {
    if (writer !== w) return false;
    try {
      await w.write(encoder.encode(`${line}\n`));
      return true;
    } catch (err) {
      console.warn('COM display: write failed', err);
      return false;
    }
  });
  queue = job;
  return job;
}

const clearTimer = () => {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
};

// Show a screen. `then` runs after `ms` unless another screen is shown first.
function show(line, then, ms) {
  clearTimer();
  send(line);
  if (then) {
    timer = setTimeout(() => {
      timer = null;
      then();
    }, ms);
  }
}

// ── Connection ────────────────────────────────────────────────────────

async function readLoop(p) {
  // Nothing needs the replies, but reading keeps the port healthy and tells us when it is unplugged.
  while (p.readable && keepReading) {
    const r = p.readable.getReader();
    reader = r;
    try {
      for (;;) {
        const { done } = await r.read();
        if (done) break;
      }
    } catch {
      await sleep(50);
    } finally {
      r.releaseLock();
      reader = null;
    }
  }
  await teardown(p);
}

async function teardown(p) {
  if (port !== p) return;
  keepReading = false;
  try { writer?.releaseLock(); } catch { /* already released */ }
  writer = null;
  port = null;
  try { await p.close(); } catch { /* already closed */ }
  state.connected = false;
  emit();
}

async function open(p) {
  if (port || state.connecting) return state.connected;
  state.connecting = true;
  state.error = '';
  emit();
  try {
    await p.open({
      baudRate: config.baudRate,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      flowControl: 'none'
    });
    port = p;
    writer = p.writable.getWriter();
    keepReading = true;
    queue = sleep(OPEN_SETTLE_MS);   // commands sent now go out after the device has started
    state.connected = true;
    readLoop(p);
    if (lastLine) send(lastLine);    // put the right screen on the display
    return true;
  } catch (err) {
    console.warn('COM display: could not open the port', err);
    state.error = 'Could not open the port. Check the baud rate and that no other program is using it.';
    port = null;
    writer = null;
    try { await p.close(); } catch { /* not open */ }
    return false;
  } finally {
    state.connecting = false;
    emit();
  }
}

// The port the user chose is remembered (USB vendor/product id) so only that one is reopened later.
const infoKey = (p) => {
  try {
    const i = p.getInfo?.() || {};
    return i.usbVendorId ? `${i.usbVendorId}:${i.usbProductId}` : '';
  } catch { return ''; }
};
const savedPort = () => { try { return localStorage.getItem('comPortInfo') || ''; } catch { return ''; } };

// Must be called from a click: the port list opens so the user can choose the COM port.
async function connect() {
  if (!hasSerial || port) return state.connected;
  state.error = '';
  try {
    const p = await navigator.serial.requestPort();
    const ok = await open(p);
    if (ok) { try { localStorage.setItem('comPortInfo', infoKey(p)); } catch { /* ignore */ } }
    return ok;
  } catch (err) {
    if (err.name === 'NotFoundError') state.error = 'No port selected.';
    else console.warn('COM display: connect failed', err);
    emit();
    return false;
  }
}

// Uses a port the user allowed earlier, no click needed.
// (In Merchant Hub only the port the user picked is ever allowed.)
async function autoConnect() {
  if (!hasSerial || port || state.connecting) return;
  try {
    const want = savedPort();
    if (!want) return;                       // nothing chosen yet: wait for the user to press Connect
    const ports = await navigator.serial.getPorts();
    const match = ports.find((p) => infoKey(p) === want);
    if (match) await open(match);
  } catch (err) {
    console.warn('COM display: auto-connect failed', err);
  }
}

async function disconnect() {
  keepReading = false;
  try { await reader?.cancel(); } catch { /* ignore */ }
  if (!reader && port) await teardown(port);
}

// Baud rate can only be changed while disconnected (like the serial monitor page).
function setBaud(n) {
  n = Number(n);
  if (!n || port || state.connecting) return;
  config.baudRate = n;
  state.baudRate = n;
  try { localStorage.setItem('comBaud', String(n)); } catch { /* ignore */ }
  emit();
}

if (hasSerial) {
  navigator.serial.addEventListener('disconnect', (e) => {
    if (e.target === port) disconnect();
  });
  navigator.serial.addEventListener('connect', () => { autoConnect(); });
  autoConnect();
}

// ── Screens ───────────────────────────────────────────────────────────
// info = { reference, orderNumber, amount, date? }

const showWelcome = () => show(welcomeLine());

const showQr = (qr) => show(qrLine(qr));

const showPending = (info) => show(statusLine('DisplayPendingQRCodeScreen', info));

const showSuccessThenWelcome = (info) =>
  show(statusLine('DisplaySuccessQRCodeScreen', info), showWelcome, config.successMs);

const showFailThenWelcome = (info) =>
  show(statusLine('DisplayFailQRCodeScreen', info), showWelcome, config.failMs);

// A declined attempt: the same QR is still valid, so it comes back after the fail screen.
const showFailThenQr = (info, qr) =>
  show(statusLine('DisplayFailQRCodeScreen', info), () => showQr(qr), config.failMs);

const showCancelThenWelcome = (info) =>
  show(statusLine('DisplayCancelQRCodeScreen', info), showWelcome, config.cancelMs);

// Any raw command, as typed in the serial monitor page
const sendRaw = (line) => {
  clearTimer();
  return send(clean(line));
};

export const comDisplay = {
  configure: (options) => Object.assign(config, options),
  connect,
  autoConnect,
  disconnect,
  setBaud,
  sendRaw,
  showWelcome,
  showPending,
  showQr,
  showSuccessThenWelcome,
  showFailThenWelcome,
  showFailThenQr,
  showCancelThenWelcome
};

// { supported, connected, connecting, error, baudRate }
export function useComDisplay() {
  const [snapshot, setSnapshot] = useState(() => ({ ...state }));

  useEffect(() => {
    listeners.add(setSnapshot);
    setSnapshot({ ...state });
    return () => { listeners.delete(setSnapshot); };
  }, []);

  return snapshot;
}