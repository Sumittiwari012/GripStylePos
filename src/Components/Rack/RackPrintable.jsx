// The list of racks whose offer signs are printable. Saved on the server, so every device sees the same list.
import { useState } from "react";
import { ErrorBox, Field, Modal, ScanButton } from "../Audit/ui";
import { parseRackCode, RackApi } from "./rackApi";
import { findRack } from "./RackScanBox";

export default function PrintableRacksButton({ racks, onChanged }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="au-btn rk-big" onClick={() => setOpen(true)}>Printable racks</button>
      {open && <PrintableDialog racks={racks} onChanged={onChanged} onClose={() => setOpen(false)} />}
    </>
  );
}

function PrintableDialog({ racks, onChanged, onClose }) {
  const [ids, setIds] = useState(() => new Set(racks.filter((r) => r.isSignPrintable).map((r) => r.id)));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [changed, setChanged] = useState(false);

  const listed = racks.filter((r) => ids.has(r.id));
  const available = racks.filter((r) => r.isActive && !ids.has(r.id));

  const save = async (chosen, printable) => {
    setBusy(true);
    setError(null);
    try {
      await RackApi.setSignPrintable(chosen.map((r) => r.id), printable);
      setIds((old) => {
        const next = new Set(old);
        chosen.forEach((r) => (printable ? next.add(r.id) : next.delete(r.id)));
        return next;
      });
      setChanged(true);
      return true;
    } catch (e) {
      setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  // Typed entry: one code, or several separated by commas. A USB scanner types the label's link.
  const addTyped = async (e) => {
    e.preventDefault();
    if (busy) return;
    const found = [];
    const unknown = [];
    text.split(",").map((c) => c.trim()).filter(Boolean).forEach((entry) => {
      const code = parseRackCode(entry) ?? entry;
      const rack = racks.find((r) => r.isActive && r.rackCode.toLowerCase() === code.toLowerCase());
      if (rack) found.push(rack);
      else unknown.push(code);
    });
    if (found.length && !(await save(found, true))) return;
    setText(unknown.join(", ")); // codes that did not match stay in the box to be corrected
    setError(unknown.length ? new Error(`No active rack with code ${unknown.join(", ")}.`) : null);
  };

  const addScanned = (raw) => {
    const rack = findRack(racks, raw);
    if (!rack) return setError(new Error("That rack was not found."));
    save([rack], true);
  };

  const close = () => {
    if (busy) return;
    if (changed) onChanged();
    onClose();
  };

  return (
    <Modal title="Printable racks" onClose={close}>
      <form className="au-form" onSubmit={addTyped}>
        <Field label="Add rack code">
          <input className="au-input au-input-big" list="printable-rack-codes" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. R-A1, R-A2" autoComplete="off" autoFocus />
        </Field>
        <datalist id="printable-rack-codes">
          {available.map((r) => <option key={r.id} value={r.rackCode} />)}
        </datalist>
        <button className="au-btn au-btn-primary rk-big" disabled={busy || !text.trim()}>{busy ? "Saving…" : "Add"}</button>
        <ScanButton onScan={addScanned} className="au-btn rk-big">Scan rack label</ScanButton>
      </form>
      <ErrorBox error={error} />

      {listed.length === 0 ? (
        <p className="au-muted">No printable racks yet.</p>
      ) : (
        <div className="rk-chips">
          {listed.map((r) => (
            <span key={r.id} className="rk-chip">
              {r.rackCode}
              <button type="button" aria-label={`Remove ${r.rackCode}`} disabled={busy} onClick={() => save([r], false)}>×</button>
            </span>
          ))}
        </div>
      )}
    </Modal>
  );
}
