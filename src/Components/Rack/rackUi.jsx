import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react"; // npm i qrcode.react
import { qty } from "../Audit/api";
import { BarcodeInput, Modal, Stat } from "../Audit/ui";
import { RACK_BASE, RackApi, rackSession, rackUrl } from "./rackApi";
import "../Audit/audit.css";
import "./rack.css";

// Same markup and classes as Shell in ui.jsx. A separate component because
// Shell says "Stock audit" and logs out through the audit API.
// admin = true shows the "Rack manager" bar with a Log out button.
export function RackShell({ title, subtitle, actions, back, admin, children }) {
  const nav = useNavigate();
  // React Router counts the pages opened in this tab; 0 means there is nothing to go back to.
  const hasHistory = window.history.state?.idx > 0;
  // Back = the previous screen. If the page was opened directly, go to its parent page.
  const goBack = () => (hasHistory ? nav(-1) : nav(back.to));
  const logout = () => {
    rackSession.clear();
    nav(`${RACK_BASE}/login`);
  };
  return (
    <div className="au">
      <header className="au-top">
        <div className="au-brand">Racks</div>
        {admin && (
          <div className="au-who">
            <span>Rack manager</span>
            <button className="au-btn au-btn-ghost au-btn-sm" onClick={logout}>
              Log out
            </button>
          </div>
        )}
      </header>
      <main className="au-main">
        {(back || hasHistory) && (
          <button type="button" className="au-btn rk-back" onClick={goBack}>
            ← Back
          </button>
        )}
        <div className="au-head">
          <div>
            <h1>{title}</h1>
            {subtitle && <p className="au-sub">{subtitle}</p>}
          </div>
          {actions && <div className="au-actions">{actions}</div>}
        </div>
        {children}
      </main>
    </div>
  );
}

export const rackPlace = (r) => [r.godown, r.section, r.description].filter(Boolean).join(", ");

// Product search kept in the address (?q=barcode), so Back from a rack shows the result again.
export function useBarcodeSearch() {
  const [params, setParams] = useSearchParams();
  const code = params.get("q") || "";
  const [state, setState] = useState({ loading: !!code });
  const [turn, setTurn] = useState(0); // searching the same barcode again reloads it

  useEffect(() => {
    if (!code) return setState({});
    let live = true;
    setState({ loading: true });
    RackApi.locate(code)
      .then((result) => live && setState({ result }))
      .catch((error) => live && setState({ error }));
    return () => { live = false; };
  }, [code, turn]);

  const search = (value) => {
    const next = new URLSearchParams(params);
    if (value) next.set("q", value);
    else next.delete("q");
    setParams(next, { replace: true }); // no extra history entry
    setTurn((n) => n + 1);
  };

  return { ...state, code, search };
}

// Total shown under a rack's product list.
export function RackTotal({ items }) {
  const pieces = items.reduce((n, i) => n + Math.max(i.rackQuantity, 0), 0);
  return (
    <p className="rk-total">
      Total: {items.length} {items.length === 1 ? "product" : "products"}, {qty(pieces)} {pieces === 1 ? "piece" : "pieces"}
    </p>
  );
}

// Products on a rack, all in one list.
// selectable = tick boxes for moving products (manager only).
export function StockTable({ items, selectable = false, selected, onToggle, onToggleMany }) {
  const [q, setQ] = useState("");

  const t = q.trim().toLowerCase();
  const list = items.filter(
    (i) =>
      !t ||
      i.barcode?.toLowerCase().includes(t) ||
      i.productName?.toLowerCase().includes(t) ||
      i.productCode?.toLowerCase().includes(t)
  );
  const allPicked = selectable && list.length > 0 && list.every((i) => selected.has(i.productId));

  return (
    <>
      <div className="au-row" style={{ margin: ".5rem 0" }}>
        <BarcodeInput placeholder="Filter by product or barcode" value={q} onChange={setQ} />
      </div>

      {items.length === 0 ? (
        <p className="au-muted">No products on this rack yet.</p>
      ) : list.length === 0 ? (
        <p className="au-muted">No product matches the filter.</p>
      ) : (
        <div className="au-scroll">
          <table className="au-table au-table-tight rk-stock">
            <thead>
              <tr>
                {selectable && (
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select all shown"
                      checked={allPicked}
                      onChange={() => onToggleMany(list.map((i) => i.productId), !allPicked)}
                    />
                  </th>
                )}
                <th>Barcode / product</th>
                <th>Size</th>
                <th>Colour</th>
                <th className="au-num">MRP</th>
                <th className="au-num">On rack</th>
              </tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.productId}>
                  {selectable && (
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${i.productName}`}
                        checked={selected.has(i.productId)}
                        onChange={() => onToggle(i.productId)}
                      />
                    </td>
                  )}
                  <td className="rk-main">
                    <strong>{i.barcode}</strong>
                    <small className="au-block au-muted">{i.productName}</small>
                  </td>
                  <td data-label="Size">{i.size || "–"}</td>
                  <td data-label="Colour">{i.colour || "–"}</td>
                  <td className="au-num" data-label="MRP">{Number(i.mrp).toFixed(2)}</td>
                  <td className="au-num" data-label="On rack">
                    {qty(i.rackQuantity)}
                    {i.physicalQuantity != null && <small className="au-block rk-bad">Counted {qty(i.physicalQuantity)}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items.length > 0 && <RackTotal items={items} />}
    </>
  );
}

// QR code for a rack. It holds the public page address, so any phone camera
// opens that rack's stock list. Download gives a PNG with the rack code under it.
export function RackQr({ rack }) {
  const wrap = useRef(null);
  const url = rackUrl(rack.rackCode);

  const download = () => {
    const src = wrap.current.querySelector("canvas");
    const pad = 24;
    const out = document.createElement("canvas");
    out.width = src.width + pad * 2;
    out.height = src.height + pad * 2 + 40;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, pad, pad);
    ctx.fillStyle = "#16233b";
    ctx.font = "bold 24px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(rack.rackCode, out.width / 2, src.height + pad + 32);

    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = `rack-${rack.rackCode}.png`;
    a.click();
  };

  return (
    <div className="au-qr">
      <div ref={wrap}>
        <QRCodeCanvas value={url} size={200} level="M" />
      </div>
      <div className="au-qr-side">
        <p className="au-muted" style={{ margin: 0 }}>
          Print this and stick it on the rack. Anyone who scans it sees what is on the rack and how many are on it.
        </p>
        <small className="au-muted" style={{ wordBreak: "break-all" }}>{url}</small>
        <button className="au-btn" onClick={download}>Download QR code</button>
      </div>
    </div>
  );
}

// Result of "which rack is this barcode on?"  (GET /api/Rack/Locate)
// rackHref(rack) gives the page to open: manager page or public page.
export function LocateModal({ result, rackHref, onClose }) {
  return (
    <Modal title={result.product.productName} onClose={onClose}>
      <LocateResult result={result} rackHref={rackHref} />
    </Modal>
  );
}

// The same result without the dialog, for pages that show it inline.
export function LocateResult({ result, rackHref }) {
  const { product: p, racks } = result;
  return (
    <>
      <p className="au-muted">
        {[p.barcode, p.size && `Size ${p.size}`, p.colour].filter(Boolean).join(" · ")}
      </p>
      <div className="au-stats">
        <Stat label="MRP" value={Number(p.mrp).toFixed(2)} />
      </div>
      {racks.length > 0 ? (
        racks.map((rack) => (
          <div key={rack.id} className="au-banner">
            <div>
              <span className="au-codebox">{rack.rackCode}</span> <strong>{rack.rackName}</strong>
              <span className="au-chip">{qty(rack.rackQuantity)} on this rack</span>
              <small className="au-muted au-block">{[rack.godown, rack.section].filter(Boolean).join(", ") || "No location details"}</small>
            </div>
            <Link className="au-btn au-btn-primary" to={rackHref(rack)}>Open rack</Link>
          </div>
        ))
      ) : (
        <div className="au-banner au-banner-warn">This product has not been placed on a rack yet.</div>
      )}
    </>
  );
}

// Prints one label (QR code + rack code) for each rack, all on one sheet.
// It is rendered straight into <body>, so the print CSS can hide the rest of the page.
export function RackPrintSheet({ racks, onDone }) {
  useEffect(() => {
    document.body.classList.add("rack-printing");
    const t = setTimeout(() => {
      window.print(); // blocks until the print dialog is closed
      onDone();
    }, 300); // let the QR codes draw first
    return () => {
      clearTimeout(t);
      document.body.classList.remove("rack-printing");
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return createPortal(
    <div className="rack-print-root">
      <div className="rack-print-grid">
        {racks.map((r) => (
          <div key={r.id} className="rack-print-label">
            <QRCodeSVG value={rackUrl(r.rackCode)} size={170} level="M" />
            <div className="rack-print-code">{r.rackCode}</div>
            {r.rackName && <div className="rack-print-name">{r.rackName}</div>}
            <div className="rack-print-place">{[r.godown, r.section].filter(Boolean).join(", ")}</div>
          </div>
        ))}
      </div>
    </div>,
    document.body
  );
}