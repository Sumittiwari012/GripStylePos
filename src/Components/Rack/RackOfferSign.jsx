// A large sale sign for one rack, with one summary offer worded from the prices on it.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { costPlusPrice, getJson, offerFor, rupees } from "./ProductLabels";
import { RackApi } from "./rackApi";
import Sign, { SIGN_FONT } from "./RackSignArt";

const FLAT = 1, PERCENT = 2, FIXED = 5, COSTPLUS = 6; // offer type ids
export const SIZES = [
  { id: "roll", name: "Large label 100 × 150 mm", w: 100, h: 150 },
  { id: "a6", name: "A6", w: 105, h: 148 },
  { id: "a5", name: "A5", w: 148, h: 210 },
  { id: "a4", name: "A4", w: 210, h: 297 },
];

const matches = (product, offer, offers) =>
  offer.offerTypeId === COSTPLUS
    ? costPlusPrice(product, offer, offers) !== null
    : offer.buySlots.some((s) =>
        s.isGroup ? product.groupIds.includes(s.tempGroupId) : s.subCategoryId === product.subCategoryId
      );

// The value most items share (more than half of "total"), or undefined.
function common(values, total) {
  const counts = new Map();
  values.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  return [...counts].find(([, n]) => n * 2 > total)?.[0];
}

// Headline ideas for the rack, best first. Empty = no offer applies.
export function headlines(rows, offers) {
  const covered = rows.filter((r) => offers.some((o) => matches(r.product, o, offers)));
  if (!covered.length) return [];
  const total = covered.length;
  const deals = covered
    .map((r) => ({ mrp: r.mrp, price: offerFor(r.product, r.mrp, offers)?.price }))
    .filter((d) => d.price !== undefined);

  // The same saving or combo on most products, e.g. "Flat 20% off" or "Any 3 for ₹999".
  const shared = common(
    covered.flatMap((r) => {
      const words = offers.filter((o) => matches(r.product, o, offers)).map((o) => {
        const need = o.buySlots.reduce((n, s) => n + (s.qty || 0), 0);
        if (o.offerTypeId === PERCENT && need <= 1) return `Flat ${o.discountPercentage}% off`;
        if (o.offerTypeId === FLAT && need <= 1) return `Flat ${rupees(Number(o.flatAmount))} off`;
        if (o.offerTypeId !== FIXED && need > 1 && Number(o.comboPrice) > 0) return `Any ${need} for ${rupees(Number(o.comboPrice))}`;
        return null;
      });
      return [...new Set(words.filter(Boolean))];
    }),
    total
  );

  const prices = deals.map((d) => d.price);
  const samePrice = common(prices, total);
  const most = Math.max(0, ...deals.map((d) => Math.floor((1 - d.price / d.mrp) * 100)));

  const ideas = [];
  if (samePrice !== undefined) ideas.push(`Flat ${rupees(samePrice)}`);
  if (shared) ideas.push(shared);
  if (prices.length) ideas.push(`${rupees(Math.min(...prices))} onwards`);
  if (most > 0) ideas.push(`Up to ${most}% off`);
  return ideas.length ? ideas : ["Special offers"];
}

// Shrinks everything until the sign fits on its page.
export function fit(sign, size) {
  const body = sign.querySelector(".sign-body");
  let mm = Math.min(size.w, size.h) / 16;
  sign.style.fontSize = `${mm}mm`;
  // too tall for the page, or a big word or price wider than its column
  const tooBig = () =>
    body.offsetHeight > sign.clientHeight ||
    [...sign.querySelectorAll("[data-fit]")].some((el) => el.scrollWidth > el.clientWidth);
  while (mm > 1.5 && tooBig()) {
    mm -= 0.2;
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
  const [ideas, setIdeas] = useState(null); // null = still loading
  const [error, setError] = useState("");
  const [sizeId, setSizeId] = useState("roll");
  const [landscape, setLandscape] = useState(false);
  const [typedTitle, setTitle] = useState(null); // null = use the first suggestion
  const [banner, setBanner] = useState("Special discount");
  const [, setFontReady] = useState(false); // redraws the preview once the font arrives
  const preview = useRef(null);

  useEffect(() => {
    Promise.all([RackApi.scan(rack.id), getJson("?onlyLive=true"), getJson("/product-memberships")])
      .then(([scan, live, memberships]) => {
        const byBarcode = new Map(memberships.map((p) => [p.barcode, p]));
        const rows = scan.items
          .map((i) => ({ product: byBarcode.get(i.barcode), mrp: Number(i.mrp) }))
          .filter((r) => r.product);
        setIdeas(headlines(rows, live));
      })
      .catch((e) => setError(e.message));
  }, [rack.id]);

  const paper = SIZES.find((s) => s.id === sizeId);
  const size = landscape ? { ...paper, w: paper.h, h: paper.w } : paper;
  const title = typedTitle ?? ideas?.[0] ?? "";
  const sign = <Sign size={size} banner={banner} headline={title} rackCode={rack.rackCode} />;
  const zoom = 260 / ((size.w * 96) / 25.4); // preview is 260 px wide

  useEffect(() => {
    document.fonts?.load("900 16px Poppins").then(() => setFontReady(true)).catch(() => {});
  }, [ideas]);

  useEffect(() => {
    preview.current?.querySelectorAll(".sign").forEach((el) => fit(el, size));
  });

  const print = () => {
    document.getElementById("sign-print-frame")?.remove();
    const frame = document.createElement("iframe");
    frame.id = "sign-print-frame";
    // off screen but full size, so the text can be measured
    frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${size.w}mm;height:${size.h}mm;border:0`;
    frame.onload = async () => {
      await frame.contentDocument.fonts.load("900 16px Poppins").catch(() => {}); // measure with the real font
      await frame.contentDocument.fonts.load("16px Anton", "SALE₹").catch(() => {}); // A5 colour sign
      frame.contentDocument.querySelectorAll(".sign").forEach((el) => fit(el, size));
      frame.contentWindow.focus();
      frame.contentWindow.print();
    };
    const body = renderToStaticMarkup(sign);
    // A5 landscape is printed across the top half of an upright A4 sheet
    const page = sizeId === "a5" && landscape ? SIZES.find((s) => s.id === "a4") : size;
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>Offer sign</title><link rel="stylesheet" href="${SIGN_FONT}"><style>
      @page { size: ${page.w}mm ${page.h}mm; margin: 0; }
      html, body { margin: 0; padding: 0; }
    </style></head><body>${body}</body></html>`;
    document.body.appendChild(frame);
  };

  return createPortal(
    <div className="au" style={{ position: "fixed", inset: 0, zIndex: 900, overflow: "auto" }}>
      <link rel="stylesheet" href={SIGN_FONT} />
      <main className="au-main">
        <button type="button" className="au-btn rk-back" onClick={onClose}>← Close</button>
        <h1>Offer sign · rack {rack.rackCode}</h1>
        <div className="au-moverow">
          <input className="au-input" value={banner} maxLength={28} onChange={(e) => setBanner(e.target.value)} aria-label="Banner text" placeholder="Banner text" />
          <input className="au-input" value={title} maxLength={24} onChange={(e) => setTitle(e.target.value)} aria-label="Offer in the circle" placeholder="Offer, e.g. Flat ₹299" />
          <select className="au-input" value={sizeId} onChange={(e) => setSizeId(e.target.value)} aria-label="Sign size">
            {SIZES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select className="au-input" value={landscape ? "landscape" : "portrait"} onChange={(e) => setLandscape(e.target.value === "landscape")} aria-label="Page direction">
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </div>
        <div className="rk-actions">
          {ideas?.map((idea) => (
            <button key={idea} type="button" className={title === idea ? "au-btn au-btn-primary" : "au-btn"} onClick={() => setTitle(idea)}>
              {idea}
            </button>
          ))}
        </div>

        {error && <div className="au-banner au-banner-warn">{error}</div>}
        {!ideas && !error && <p className="au-muted">Loading…</p>}
        {ideas?.length === 0 && <p className="au-muted">No running offer applies to the products on this rack.</p>}

        {title && (
          <div ref={preview} className="rk-actions">
            <div style={{ width: size.w * zoom * 96 / 25.4, height: size.h * zoom * 96 / 25.4, border: "1px solid #ccc", overflow: "hidden" }}>
              <div style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}>{sign}</div>
            </div>
          </div>
        )}

        <button type="button" className="au-btn au-btn-primary rk-big" disabled={!title.trim()} onClick={print}>Print sign</button>
      </main>
    </div>,
    document.body
  );
}