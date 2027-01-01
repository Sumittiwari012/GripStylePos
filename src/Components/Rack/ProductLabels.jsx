// Barcode labels for the products on a rack, drawn with a template from the design studio.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { API_BASE } from "../Audit/api";
import TemplateLibrary, { VoucherCanvas, getSavedTemplates, blankDesign } from "../Offers/TemplateLibrary";
import { GlobalStyles } from "../Offers/TemplateLibrary/components/GlobalStyles";
import { RackApi } from "./rackApi";

const FLAT = 1, PERCENT = 2, FIXED = 5, COSTPLUS = 6; // offer type ids
export const rupees = (n) => `₹${Number(n.toFixed(2))}`;

export async function getJson(path) {
  const res = await fetch(`${API_BASE}/api/MOffer${path}`);
  if (!res.ok) throw new Error(`Could not load offers (${res.status}).`);
  return res.json();
}

const matchesSlot = (product, s) =>
  s.isGroup ? product.groupIds.includes(s.tempGroupId) : s.subCategoryId === product.subCategoryId;

// Selling price sent by the API for this barcode under a cost plus offer, or null.
// A barcode that is in any other running offer (BUY or GET) never gets cost plus.
export function costPlusPrice(product, offer, offers) {
  const blocked = offers.some(
    (o) => o.offerTypeId !== COSTPLUS && [...o.buySlots, ...o.getSlots].some((s) => matchesSlot(product, s))
  );
  if (blocked || !offer.buySlots.some((s) => matchesSlot(product, s))) return null;
  const code = String(product.barcode).trim().toLowerCase();
  const row = (offer.costPlusPrices || []).find((p) => String(p.barcode).trim().toLowerCase() === code);
  return row ? Number(row.price) : null;
}

// Lowest price one piece gets from the running offers, or null.
// Bundle and Buy X Get Y have no single-piece price, so they are skipped.
export function offerFor(product, mrp, offers) {
  if (!product) return null;
  let best = null;
  for (const o of offers) {
    const matched = o.buySlots.some(
      (s) =>
        matchesSlot(product, s) &&
        (o.offerTypeId === FIXED || o.offerTypeId === COSTPLUS || s.qty === 1) // "buy 2 or more" is not a single-piece price
    );
    if (!matched) continue;
    let price = null;
    if (o.offerTypeId === FIXED) price = Number(o.comboPrice);
    else if (o.offerTypeId === PERCENT) price = mrp * (1 - o.discountPercentage / 100);
    else if (o.offerTypeId === FLAT) price = mrp - o.flatAmount;
    else if (o.offerTypeId === COSTPLUS) price = costPlusPrice(product, o, offers);
    if (price === null) continue;
    // cost plus is kept exact, so the label shows the same price as the bill
    if (o.offerTypeId !== COSTPLUS) price = Math.round(Math.max(price, 0));
    if (price < mrp && (!best || price < best.price)) best = { price, name: o.name };
  }
  return best;
}

function safeDimensions(design) {
  const widthMM = Number(design?.widthMM) > 0 ? Number(design.widthMM) : 50;
  const heightMM = Number(design?.heightMM) > 0 ? Number(design.heightMM) : 25;
  return { widthMM, heightMM };
}

// Used until a template of your own is chosen: 50 x 25 mm
function defaultDesign() {
  const text = (id, value, x, y, fontSize) => ({
    id, type: "text", text: value, x, y, fontSize, fontWeight: 700,
    font: "'Inter', sans-serif", color: "#000000", bgColor: "transparent", opacity: 1, visible: true,
  });
  const base = blankDesign();
  return {
    ...base,
    name: "Product label 50×25",
    widthMM: 50,
    heightMM: 25,
    qr: { ...base.qr, color: "#000000" },
    barcode: { ...base.barcode, x: 10, y: 24, width: 180, height: 38 },
    qrText: { ...base.qrText, x: 10, y: 74, fontSize: 11, color: "#000000" },
    codeTypes: { qrCode: false, barcode: true, text: true },
    elements: [
      { ...text("name", "{{ProductName}}", 10, 16, 11), maxChars: 20 }, // leaves room for the rack code
      text("size", "{{Size}}", 165, 74, 11),
      text("mrp", "MRP {{MRP}}", 10, 93, 13),
      text("offer", "Offer {{OfferPrice}}", 100, 93, 15),
    ],
  };
}

// Puts the rack code in the top right corner, unless the template already places {{RackCode}} itself.
function withRackCode(design, rackCode) {
  const elements = Array.isArray(design.elements) ? design.elements : [];
  const hasRackTag = elements.some((el) => el.id === "rackTag" || (el.type === "text" && el.text.includes("{{RackCode}}")));
  if (hasRackTag) return design;
  const fontSize = 11;
  const width = String(rackCode || "").length * fontSize * 0.65;
  const tag = {
    id: "rackTag", type: "text", text: "{{RackCode}}", x: Math.max(195 - width, 5), y: 16, fontSize, fontWeight: 800,
    font: "'Inter', sans-serif", color: "#000000", bgColor: "#FFFFFF", opacity: 1, visible: true,
  };
  return { ...design, elements: [...elements, tag] };
}

// Puts one product into the template without hiding multi-token text boxes when a single optional field is blank.
export function fill(design, values) {
  const { widthMM, heightMM } = safeDimensions(design);
  const barcodeValue = String(values.Barcode || "");
  return {
    ...design,
    widthMM,
    heightMM,
    qr: { ...design.qr, value: barcodeValue },
    barcode: design.barcode ? { ...design.barcode, value: barcodeValue } : design.barcode,
    qrText: design.qrText ? { ...design.qrText, text: barcodeValue } : design.qrText,
    elements: (design.elements || []).map((el) => {
      if (el.type !== "text") return { ...el };
      let replacedAny = false;
      let filledAny = false;
      const text = el.text.replace(/\{\{(\w+)\}\}/g, (token, key) => {
        const name = key === "CouponName" ? "ProductName" : key;
        if (!(name in values)) return token;
        replacedAny = true;
        const val = values[name] == null ? "" : String(values[name]);
        if (val) filledAny = true;
        return val;
      });
      const cleaned = replacedAny
        ? text
            .replace(/\b(MRP|Offer)\s*(?=[,·\-/]|$)/gi, "")
            .replace(/\s*[·•|]\s*(?=\s*[·•|]|$)/g, "")
            .replace(/\s{2,}/g, " ")
            .trim()
        : text;
      const isEmpty = replacedAny && !filledAny;
      return {
        ...el,
        text: shorten(cleaned, el.maxChars),
        visible: Boolean(el.visible) && !isEmpty && cleaned.length > 0,
      };
    }),
  };
}
const shorten = (t, max = 28) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

export default function ProductLabelsButton({ rack }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="au-btn" onClick={() => setOpen(true)}>Barcode labels</button>
      {open && <LabelDialog rack={rack} onClose={() => setOpen(false)} />}
    </>
  );
}

function LabelDialog({ rack, onClose }) {
  const [data, setData] = useState(null); // { items, offers, products }
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState(localStorage.getItem("labelTemplate") || "");
  const [designing, setDesigning] = useState(false);
  const [showMrp, setShowMrp] = useState(true);
  const [showOffer, setShowOffer] = useState(true);
  const [perPiece, setPerPiece] = useState(true); // as many labels as the rack count
  const [skipped, setSkipped] = useState(() => new Set());
  const [error, setError] = useState("");

  const loadTemplates = () =>
    getSavedTemplates()
      .then((list) => setTemplates(Array.isArray(list) ? list : []))
      .catch(() => setTemplates([]));

  useEffect(() => {
    loadTemplates();
    Promise.all([RackApi.scan(rack.id), getJson("?onlyLive=true"), getJson("/product-memberships")])
      .then(([scan, offers, memberships]) =>
        setData({ items: scan.items || [], offers: offers || [], products: new Map((memberships || []).map((p) => [p.barcode, p])) })
      )
      .catch((e) => setError(e.message));
  }, [rack.id]);

  const rawDesign = templates.find((t) => String(t.id) === String(templateId)) || defaultDesign();
  const design = { ...rawDesign, ...safeDimensions(rawDesign) };

  const choose = (id) => {
    const nextId = String(id || "");
    setTemplateId(nextId);
    localStorage.setItem("labelTemplate", nextId);
  };

  const rows = (data?.items || []).map((i) => ({
    ...i,
    offer: offerFor(data.products.get(i.barcode), Number(i.mrp), data.offers),
  }));
  const chosen = rows.filter((r) => !skipped.has(r.barcode));

  const labelFor = (r) =>
    fill(withRackCode(design, rack.rackCode), {
      Barcode: r.barcode,
      ProductName: r.productName || "",
      Size: r.size || "",
      Colour: r.colour || "",
      MRP: showMrp && Number.isFinite(Number(r.mrp)) ? rupees(Number(r.mrp)) : "",
      OfferPrice: showOffer && r.offer ? rupees(r.offer.price) : "",
      OfferName: showOffer && r.offer ? r.offer.name : "",
      RackCode: rack.rackCode,
    });

  const labels = chosen.flatMap((r) => Array(perPiece ? Math.max(r.physicalQuantity ?? r.rackQuantity, 0) : 1).fill(r));

  const toggle = (barcode) =>
    setSkipped((prev) => {
      const next = new Set(prev);
      if (!next.delete(barcode)) next.add(barcode);
      return next;
    });

  if (designing) {
    const done = (id) => {
      loadTemplates();
      if (id) choose(id);
      setDesigning(false);
    };
    return createPortal(
      <div style={{ position: "fixed", inset: 0, zIndex: 1000, overflow: "auto", background: "#fff" }}>
        <TemplateLibrary selectedTemplate={templateId || null} onSelect={done} onBack={() => done()} />
      </div>,
      document.body
    );
  }

  const previewDesign = chosen[0] ? labelFor(chosen[0]) : null;

  return createPortal(
    <>
      <GlobalStyles />
      <div className="au" style={{ position: "fixed", inset: 0, zIndex: 900, overflow: "auto" }}>
        <main className="au-main">
          <button type="button" className="au-btn rk-back" onClick={onClose}>← Close</button>
          <h1>Barcode labels · rack {rack.rackCode}</h1>

          <div className="au-moverow">
            <select className="au-input" value={templateId} onChange={(e) => choose(e.target.value)} aria-label="Label template">
              <option value="">Default label (50 × 25 mm)</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.widthMM} × {t.heightMM} mm)</option>
              ))}
            </select>
            <button type="button" className="au-btn" onClick={() => setDesigning(true)}>Design templates</button>
          </div>

          <div className="au-selbar">
            <label><input type="checkbox" checked={showMrp} onChange={(e) => setShowMrp(e.target.checked)} /> Show MRP</label>
            <label><input type="checkbox" checked={showOffer} onChange={(e) => setShowOffer(e.target.checked)} /> Show offer price</label>
            <label><input type="checkbox" checked={perPiece} onChange={(e) => setPerPiece(e.target.checked)} /> One label per piece on the rack</label>
          </div>

          {error && <div className="au-banner au-banner-warn">{error}</div>}
          {!data && !error && <p className="au-muted">Loading…</p>}
          {data && rows.length === 0 && <p className="au-muted">No products on this rack.</p>}

          {previewDesign && (
            <div
              className="label-preview-box"
              style={{
                width: 320,
                maxWidth: "100%",
                aspectRatio: `${design.widthMM} / ${design.heightMM}`,
                overflow: "hidden",
                position: "relative",
                border: "1px solid #ccc",
                background: "#fff",
              }}
            >
              <style>{`
                .label-preview-box > svg,
                .label-preview-box > div > svg {
                  display: block;
                  width: 100%;
                  height: 100%;
                }
              `}</style>
              <VoucherCanvas
                key={`${templateId}-${chosen[0].barcode}-${showMrp}-${showOffer}-${rack.rackCode}`}
                design={previewDesign}
                idSuffix="-preview"
              />
            </div>
          )}

          {rows.length > 0 && (
            <div className="rk-actions">
              <button type="button" className="au-btn" onClick={() => setSkipped(new Set())}>Select all</button>
              <button type="button" className="au-btn" onClick={() => setSkipped(new Set(rows.map((r) => r.barcode)))}>Unselect all</button>
              <span className="au-muted">{chosen.length} of {rows.length} products selected</span>
            </div>
          )}

          {rows.map((r) => (
            <label key={r.barcode} className="rk-product">
              <span>
                <input type="checkbox" checked={!skipped.has(r.barcode)} onChange={() => toggle(r.barcode)} />{" "}
                <strong>{r.barcode}</strong> {r.productName} · {Math.max(r.physicalQuantity ?? r.rackQuantity, 0)} on rack
              </span>
              <span>
                MRP {rupees(Number(r.mrp))}
                {r.offer ? <strong> · Offer {rupees(r.offer.price)} ({r.offer.name})</strong> : " · No offer price"}
              </span>
            </label>
          ))}

          <div className="rk-actions">
            <button
              type="button"
              className="au-btn au-btn-primary rk-big"
              disabled={!labels.length}
              onClick={() => printLabels(design, labels.map(labelFor), setError)}
            >
              Print {labels.length} label{labels.length === 1 ? "" : "s"}
            </button>
          </div>
        </main>
      </div>
    </>,
    document.body
  );
}

// Prints from a hidden frame that holds nothing but the labels, one per page.
function printLabels(design, designs, onError) {
  try {
    onError("");
    const { widthMM, heightMM } = safeDimensions(design);
    const pages = designs
      .map((d, i) => `<div class="label">${renderToStaticMarkup(<VoucherCanvas design={d} idSuffix={`-print${i}`} />)}</div>`)
      .join("");

    document.getElementById("label-print-frame")?.remove(); // left over from the last print
    const frame = document.createElement("iframe");
    frame.id = "label-print-frame";
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    frame.onload = () => {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    };
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap">
      <style>
        @page { size: ${widthMM}mm ${heightMM}mm; margin: 0; }
        html, body { margin: 0; padding: 0; }
        .label { width: ${widthMM}mm; height: ${heightMM}mm; overflow: hidden; break-after: page; }
        .label:last-child { break-after: auto; }
        .label > svg { display: block; width: 100%; height: 100%; }
      </style></head><body>${pages}</body></html>`;
    document.body.appendChild(frame);
  } catch (e) {
    onError(`Could not prepare the labels: ${e.message}`);
  }
}