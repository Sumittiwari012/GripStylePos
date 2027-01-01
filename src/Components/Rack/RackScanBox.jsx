import { useState } from "react";
import { ErrorBox, Field, ScanButton } from "../Audit/ui";
import { parseRackCode } from "./rackApi";

// Finds the rack from a scanned label (QR holds a link) or a typed rack number.
// Old labels that hold the rack's id still work.
export const findRack = (racks, text) => {
  const code = (parseRackCode(text) ?? String(text).trim()).toLowerCase();
  return (
    racks.find((r) => r.isActive && r.rackCode.toLowerCase() === code) ||
    racks.find((r) => r.isActive && String(r.id) === code)
  );
};

// Scan a rack label with the camera or a USB scanner, or type the rack number.
export function RackScanBox({ racks, onPick, label = "Scan the rack label" }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState(null);
  const pick = (raw) => {
    if (!String(raw).trim()) return;
    const rack = findRack(racks, raw);
    setText("");
    if (!rack) return setErr(new Error("That rack was not found. Scan the label on the rack."));
    setErr(null);
    onPick(rack);
  };
  return (
    <form className="au-form" onSubmit={(e) => { e.preventDefault(); pick(text); }}>
      <ScanButton onScan={pick} className="au-btn au-btn-primary rk-big">{label}</ScanButton>
      <Field label="Or type the rack number">
        <input className="au-input au-input-big" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" autoFocus />
      </Field>
      <button className="au-btn rk-big" disabled={!text.trim()}>Open rack</button>
      <ErrorBox error={err} />
    </form>
  );
}
