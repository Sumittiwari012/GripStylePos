// Product movement: scan products into a cart, then scan a rack and move them all there.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Card, ErrorBox, Field, Modal, ScanButton } from "../Audit/ui";
import { parseRackCode, RACK_BASE, RackApi } from "./rackApi";
import { findRack, RackScanBox } from "./RackScanBox";
import CameraScanner from "./CameraScanner";

const CART_KEY = "rackMoveCart"; // the cart survives a refresh or a new login
const CAMERA_KEY = "rackKeepCameraOn"; // off unless this device opted in
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

const loadCart = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

export default function ProductMovement({ racks, onMoved }) {
  const cartRef = useRef(loadCart()); // always current, even between quick scans
  const [cart, setCart] = useState(cartRef.current);
  const [barcode, setBarcode] = useState("");
  const [choosing, setChoosing] = useState(false); // false = filling the cart, true = picking the rack
  const [target, setTarget] = useState(null); // rack waiting for confirmation
  const [done, setDone] = useState(null);
  const [error, setError] = useState(null);
  const [keyboard, setKeyboard] = useState(false); // phones: on-screen keyboard only when asked for
  const [isPhone] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const input = useRef(null);
  const [keepCamera, setKeepCamera] = useState(() => localStorage.getItem(CAMERA_KEY) === "1");
  const toggleCamera = (on) => {
    localStorage.setItem(CAMERA_KEY, on ? "1" : "0");
    setKeepCamera(on);
  };

  // Keep the barcode box focused, ready for a handheld scanner or typing.
  useEffect(() => {
    if (!choosing && !target) input.current?.focus({ preventScroll: true });
  });
  const refocus = () =>
    setTimeout(() => {
      // leave it alone if the person moved to another box
      if (!document.activeElement?.matches("input, select, textarea")) input.current?.focus({ preventScroll: true });
    }, 100);

  const update = (change) => {
    cartRef.current = change(cartRef.current);
    localStorage.setItem(CART_KEY, JSON.stringify(cartRef.current));
    setCart(cartRef.current);
  };
  const patch = (code, values) => update((c) => c.map((l) => (same(l.barcode, code) ? { ...l, ...values } : l)));
  const drop = (code) => update((c) => c.filter((l) => !same(l.barcode, code)));

  const lookUp = async (code) => {
    try {
      const p = await RackApi.findByBarcode(code);
      patch(code, { barcode: p.barcode, name: p.productName, racks: p.racks });
    } catch (e) {
      drop(code);
      setError(new Error(`Barcode ${code} was not added. ${e.message}`));
    }
  };

  // Finish any lookup that a refresh interrupted.
  useEffect(() => {
    cartRef.current.filter((l) => !l.name).forEach((l) => lookUp(l.barcode));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const loading = cart.some((l) => !l.name);
  const pieces = cart.reduce((n, l) => n + l.quantity, 0);

  const add = (raw) => {
    const code = String(raw).trim();
    if (!code || target) return; // ignore scans while the confirmation is open
    setBarcode("");
    setError(null);
    setDone(null);
    // A rack label scanned here goes straight to the confirmation.
    if (parseRackCode(code)) {
      const rack = findRack(racks, code);
      if (!rack) return setError(new Error("That rack was not found."));
      if (!cartRef.current.length) return setError(new Error("The cart is empty. Scan products first."));
      if (cartRef.current.some((l) => !l.name)) return setError(new Error("Still adding products. Scan the rack again."));
      return setTarget(rack);
    }
    const line = cartRef.current.find((l) => same(l.barcode, code));
    // same barcode again = one more piece; the last scanned product is always on top
    if (line) return update((c) => [{ ...line, quantity: line.quantity + 1 }, ...c.filter((l) => l !== line)]);
    update((c) => [{ barcode: code, quantity: 1, name: "", racks: [] }, ...c]);
    lookUp(code);
  };

  const clear = () => {
    if (!window.confirm("Empty the cart?")) return;
    update(() => []);
    setChoosing(false);
    setError(null);
  };

  const finished = (rack, moved) => {
    update(() => []);
    setTarget(null);
    setChoosing(false);
    setDone({ rack, moved });
    onMoved();
  };

  return (
    <>
      {done && (
        <div className="rk-done" role="status">
          ✓ {done.moved} {done.moved === 1 ? "piece is" : "pieces are"} now on rack {done.rack.rackCode}.{" "}
          <Link to={`${RACK_BASE}/manage/${done.rack.id}`}>Open rack</Link>
        </div>
      )}

      {!choosing ? (
        <Card title="Step 1: Scan the products to move">
          <form className="au-form" onSubmit={(e) => { e.preventDefault(); add(barcode); }}>
            {isPhone && keepCamera ? (
              <CameraScanner onScan={add} />
            ) : (
              <ScanButton onScan={add} className="au-btn au-btn-primary rk-big">Scan with camera</ScanButton>
            )}
            {isPhone && (
              <div className="au-selbar">
                <label>
                  <input type="checkbox" checked={keepCamera} onChange={(e) => toggleCamera(e.target.checked)} /> Keep camera on
                </label>
              </div>
            )}
            <Field label="Or type the barcode">
              <input
                ref={input}
                className="au-input au-input-big"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                onBlur={refocus}
                inputMode={isPhone && !keyboard ? "none" : "text"}
                autoComplete="off"
                autoFocus
              />
            </Field>
            <button className="au-btn rk-big" disabled={!barcode.trim()}>Add to cart</button>
            {isPhone && (
              <button type="button" className="au-btn au-btn-ghost" onClick={() => { setKeyboard(!keyboard); input.current?.blur(); }}>
                {keyboard ? "Hide keyboard" : "Type with keyboard"}
              </button>
            )}
          </form>
          <ErrorBox error={error} />
        </Card>
      ) : (
        <Card title="Step 2: Scan the new rack">
          <RackScanBox racks={racks} onPick={setTarget} />
          <button type="button" className="au-btn rk-big" onClick={() => setChoosing(false)}>Add more products</button>
        </Card>
      )}

      <Card title="Cart">
        {cart.length === 0 ? (
          <p className="au-muted">The cart is empty. Scan the first product.</p>
        ) : (
          <>
            {cart.map((l) => (
              <div key={l.barcode} className="rk-product">
                <div className="rk-info">
                  <strong>{l.name || "Looking up…"}</strong>
                  <span className="au-muted">{l.barcode}</span>
                  {l.name && (
                    <span className="au-muted">
                      {l.racks.length ? `Now on ${l.racks.map((r) => `${r.rackCode} (${r.rackQuantity})`).join(", ")}` : "Not on a rack yet"}
                    </span>
                  )}
                </div>
                <div className="rk-actions rk-qty">
                  <button type="button" className="au-btn" aria-label={`One less ${l.name}`} disabled={l.quantity <= 1} onClick={() => patch(l.barcode, { quantity: l.quantity - 1 })}>−</button>
                  <strong className="rk-count">{l.quantity}</strong>
                  <button type="button" className="au-btn" aria-label={`One more ${l.name}`} onClick={() => patch(l.barcode, { quantity: l.quantity + 1 })}>+</button>
                  <button type="button" className="au-btn au-btn-ghost" onClick={() => drop(l.barcode)}>Remove</button>
                </div>
              </div>
            ))}
            <p className="rk-total">Total: {cart.length} {cart.length === 1 ? "product" : "products"}, {pieces} {pieces === 1 ? "piece" : "pieces"}</p>
            <div className="rk-actions">
              {!choosing && (
                <button type="button" className="au-btn au-btn-primary rk-big" disabled={loading} onClick={() => { setError(null); setDone(null); setChoosing(true); }}>
                  Next: scan the rack
                </button>
              )}
              <button type="button" className="au-btn au-btn-ghost" onClick={clear}>Empty cart</button>
            </div>
          </>
        )}
      </Card>

      {target && <ConfirmMove rack={target} cart={cart} onClose={() => setTarget(null)} onDone={finished} />}
    </>
  );
}

// Asks the server what would happen, shows it, and saves only after "Yes".
function ConfirmMove({ rack, cart, onClose, onDone }) {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const items = cart.map((l) => ({ barcode: l.barcode, quantity: l.quantity }));

  useEffect(() => {
    RackApi.moveCart(rack.id, items, true).then(setPlan).catch(setError);
  }, [rack.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocked = plan?.items.some((i) => i.error);
  const moving = plan?.items.reduce((n, i) => n + (i.alreadyHere ? 0 : i.quantity), 0) ?? 0;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await RackApi.moveCart(rack.id, items, false);
      onDone(rack, moving);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };

  const describe = (i) => {
    if (i.error) return i.error;
    if (i.alreadyHere) return "Already on this rack. No change.";
    const parts = i.from.map((f) => `${f.quantity} from ${f.rackCode}`);
    if (i.unassigned > 0) parts.push(`${i.unassigned} not on a rack before`);
    if (i.physicalQuantity) parts.push(`Mismatch: counted ${i.physicalQuantity}, stock is ${i.stock}. The count will be recorded`);
    return parts.join(", ") || "Will be assigned to this rack";
  };

  return (
    <Modal title={`Move to rack ${rack.rackCode}?`} onClose={busy ? () => {} : onClose}>
      {!plan && !error && <p className="au-muted">Checking…</p>}
      {plan?.items.map((i) => (
        <div key={i.barcode} className="rk-product">
          <div className="rk-info">
            <strong>{cart.find((l) => same(l.barcode, i.barcode))?.name || i.barcode} × {i.quantity}</strong>
            <span className={i.error ? "rk-bad" : "au-muted"}>{describe(i)}</span>
          </div>
        </div>
      ))}
      {blocked && <p className="rk-bad">Nothing has been moved. Cancel and correct the cart.</p>}
      <ErrorBox error={error} />
      <div className="rk-actions">
        <button type="button" className="au-btn au-btn-primary rk-big" disabled={!plan || blocked || busy || moving === 0} onClick={save}>
          {busy ? "Moving…" : `Yes, move to ${rack.rackCode}`}
        </button>
        <button type="button" className="au-btn rk-big" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
