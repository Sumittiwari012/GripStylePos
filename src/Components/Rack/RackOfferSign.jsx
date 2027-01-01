// A large "offers on this rack" sign, worded from the prices customers actually get.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { getJson, offerFor, rupees } from "./ProductLabels";
import { RackApi } from "./rackApi";

const FLAT = 1, PERCENT = 2, FIXED = 5; // offer type ids
const SIZES = [
  { id: "roll", name: "Large label 100 × 150 mm", w: 100, h: 150, perPage: 4 },
  { id: "a6", name: "A6", w: 105, h: 148, perPage: 4 },
  { id: "a5", name: "A5", w: 148, h: 210, perPage: 6 },
  { id: "a4", name: "A4", w: 210, h: 297, perPage: 8 },
];

const matches = (product, offer) =>
  offer.buySlots.some((s) =>
    s.isGroup ? product.groupIds.includes(s.tempGroupId) : s.subCategoryId === product.subCategoryId
  );

const range = (prices) => {
  if (!prices.length) return "";
  const low = Math.min(...prices), high = Math.max(...prices);
  return low === high ? rupees(low) : `${rupees(low)} to ${rupees(high)}`;
};

// Words one offer from the rack products it applies to. The offer's name is never printed.
// big = "" means we cannot word it from its data, so the manager types it.
function describe(o, mrps) {
  const need = o.buySlots.reduce((n, s) => n + (s.qty || 0), 0);
  const buy = need > 1 ? `When you buy ${need}` : "";
  const each = (priceOf) => range(mrps.map((m) => Math.round(Math.max(priceOf(m), 0))));

  // A fixed offer is a price per piece, the same meaning as on the barcode labels.
  if (o.offerTypeId === FIXED) return { big: `At ${rupees(Number(o.comboPrice))}`, small: "", note: "" };

  if (o.offerTypeId === PERCENT || o.offerTypeId === FLAT) {
    const percent = o.offerTypeId === PERCENT;
    const off = percent ? `${o.discountPercentage}% OFF` : `${rupees(Number(o.flatAmount))} OFF`;
    if (buy) return { big: off, small: buy, note: "" };
    const price = each((m) => (percent ? m * (1 - o.discountPercentage / 100) : m - o.flatAmount));
    return { big: price, small: off, note: "" };
  }

  if (Number(o.comboPrice) > 0 && need > 1) return { big: `Any ${need} for ${rupees(Number(o.comboPrice))}`, small: "", note: "" };
  return { big: "", small: "", note: buy };
}

// Headline ideas from the best single-piece offer price of each product.
function headlines(deals) {
  if (!deals.length) return ["Offers"];
  const prices = deals.map((d) => d.price);
  const low = rupees(Math.min(...prices));
  const most = Math.max(...deals.map((d) => Math.floor((1 - d.price / d.mrp) * 100)));
  const ideas = [`${low} onwards`];
  if (new Set(prices).size > 1) ideas.push(range(prices));
  if (most > 0) ideas.push(`Up to ${most}% off`);
  return ideas;
}

function Sign({ size, title, rackCode, offers }) {
  return (
    <div className="sign" style={{ boxSizing: "border-box", width: `${size.w}mm`, height: `${size.h}mm`, padding: "6mm", overflow: "hidden", background: "#fff", color: "#000", fontFamily: "Arial, sans-serif", textAlign: "center", lineHeight: 1.15 }}>
      <div style={{ fontSize: "1.5em", fontWeight: 800, borderBottom: "0.15em solid #000", paddingBottom: "0.2em" }}>{title}</div>
      {offers.map((o) => (
        <div key={o.key} style={{ borderBottom: "0.08em dashed #000", padding: "0.5em 0" }}>
          <div style={{ fontSize: "2.1em", fontWeight: 900, overflowWrap: "anywhere" }}>{o.big}</div>
          {o.small && <div style={{ fontSize: "1em", fontWeight: 700 }}>{o.small}</div>}
          {o.note && <div style={{ fontSize: "0.8em" }}>{o.note}</div>}
        </div>
      ))}
      <div style={{ fontSize: "0.7em", marginTop: "0.6em" }}>On selected products · Rack {rackCode}</div>
    </div>
  );
}

// Shrinks the text until the whole sign fits on its page.
function fit(sign, size) {
  let mm = size.w / 16;
  sign.style.fontSize = `${mm}mm`;
  while (mm > 2 && sign.scrollHeight > sign.clientHeight + 1) {
    mm -= 0.25;
    sign.style.fontSize = `${mm}mm`;
  }
}

export default function OfferSignButton({ rack }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="au-btn" onClick={() => setOpen(true)}>Offer sign</button>
      {open && <SignDialog rack={rack} onClose={() => setOpen(false)} />}
    </>
  );
}

function SignDialog({ rack, onClose }) {
  const [offers, setOffers] = useState(null);
  const [error, setError] = useState("");
  const [sizeId, setSizeId] = useState("roll");
  const [typedTitle, setTitle] = useState(null); // null = use the first suggestion
  const [ideas, setIdeas] = useState(["Offers"]);
  const [edits, setEdits] = useState({}); // offer key -> wording typed by the manager
  const [skipped, setSkipped] = useState(() => new Set());
  const preview = useRef(null);

  useEffect(() => {
    Promise.all([RackApi.scan(rack.id), getJson("?onlyLive=true"), getJson("/product-memberships")])
      .then(([scan, live, memberships]) => {
        const byBarcode = new Map(memberships.map((p) => [p.barcode, p]));
        const rows = scan.items
          .map((i) => ({ product: byBarcode.get(i.barcode), mrp: Number(i.mrp) }))
          .filter((r) => r.product);

        const deals = rows
          .map((r) => ({ mrp: r.mrp, price: offerFor(r.product, r.mrp, live)?.price }))
          .filter((d) => d.price !== undefined);
        setIdeas(headlines(deals));

        const seen = new Set(); // two offers that read the same are printed once
        setOffers(
          live
            .map((o, n) => {
              const mrps = rows.filter((r) => matches(r.product, o)).map((r) => r.mrp);
              return { ...describe(o, mrps), key: o.id ?? n, count: mrps.length };
            })
            .filter((o) => {
              if (!o.count) return false;
              if (!o.big) return true;
              const text = `${o.big}|${o.small}|${o.note}`;
              return !seen.has(text) && !!seen.add(text);
            })
            .sort((a, b) => b.count - a.count) // offers covering the most products come first
        );
      })
      .catch((e) => setError(e.message));
  }, [rack.id]);

  const size = SIZES.find((s) => s.id === sizeId);
  const title = typedTitle ?? ideas[0];
  const chosen = (offers || [])
    .filter((o) => !skipped.has(o.key))
    .map((o) => ({ ...o, big: (edits[o.key] ?? o.big).trim() }))
    .filter((o) => o.big);
  const pages = [];
  for (let i = 0; i < chosen.length; i += size.perPage) pages.push(chosen.slice(i, i + size.perPage));
  const sign = (list) => <Sign size={size} title={title} rackCode={rack.rackCode} offers={list} />;
  const zoom = 260 / ((size.w * 96) / 25.4); // preview is 260 px wide

  useEffect(() => {
    preview.current?.querySelectorAll(".sign").forEach((el) => fit(el, size));
  });

  const toggle = (key) =>
    setSkipped((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const print = () => {
    document.getElementById("sign-print-frame")?.remove();
    const frame = document.createElement("iframe");
    frame.id = "sign-print-frame";
    // off screen but full size, so the text can be measured
    frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${size.w}mm;height:${size.h}mm;border:0`;
    frame.onload = () => {
      frame.contentDocument.querySelectorAll(".sign").forEach((el) => fit(el, size));
      frame.contentWindow.focus();
      frame.contentWindow.print();
    };
    const body = pages.map((p) => renderToStaticMarkup(sign(p))).join("");
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>Offer sign</title><style>
      @page { size: ${size.w}mm ${size.h}mm; margin: 0; }
      html, body { margin: 0; padding: 0; }
      .sign { break-after: page; } .sign:last-child { break-after: auto; }
    </style></head><body>${body}</body></html>`;
    document.body.appendChild(frame);
  };

  return createPortal(
    <div className="au" style={{ position: "fixed", inset: 0, zIndex: 900, overflow: "auto" }}>
      <main className="au-main">
        <button type="button" className="au-btn rk-back" onClick={onClose}>← Close</button>
        <h1>Offer sign · rack {rack.rackCode}</h1>
        <div className="au-moverow">
          <input className="au-input" value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} aria-label="Sign heading" />
          <select className="au-input" value={sizeId} onChange={(e) => setSizeId(e.target.value)} aria-label="Sign size">
            {SIZES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>

        <div className="rk-actions">
          {ideas.map((idea) => (
            <button key={idea} type="button" className={title === idea ? "au-btn au-btn-primary" : "au-btn"} onClick={() => setTitle(idea)}>
              {idea}
            </button>
          ))}
        </div>

        {error && <div className="au-banner au-banner-warn">{error}</div>}
        {!offers && !error && <p className="au-muted">Loading…</p>}
        {offers?.length === 0 && <p className="au-muted">No running offer applies to the products on this rack.</p>}

        {offers?.map((o) => (
          <div key={o.key} className="rk-product">
            <label>
              <input type="checkbox" checked={!skipped.has(o.key)} onChange={() => toggle(o.key)} />{" "}
              {[o.small, o.note].filter(Boolean).join(", ")} <span className="au-muted">({o.count} {o.count === 1 ? "product" : "products"})</span>
            </label>
            <input
              className="au-input"
              value={edits[o.key] ?? o.big}
              maxLength={40}
              placeholder="Type the wording, e.g. Buy 2 Get 1"
              aria-label="Wording on the sign"
              onChange={(e) => setEdits({ ...edits, [o.key]: e.target.value })}
            />
          </div>
        ))}

        <div ref={preview} className="rk-actions">
          {pages.map((p, n) => (
            <div key={`${sizeId}-${n}`} style={{ width: size.w * zoom * 96 / 25.4, height: size.h * zoom * 96 / 25.4, border: "1px solid #ccc", overflow: "hidden" }}>
              <div style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}>{sign(p)}</div>
            </div>
          ))}
        </div>

        <button type="button" className="au-btn au-btn-primary rk-big" disabled={!chosen.length} onClick={print}>
          Print {pages.length} sign{pages.length === 1 ? "" : "s"}
        </button>
      </main>
    </div>,
    document.body
  );
}
