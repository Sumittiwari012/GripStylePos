// Offer signs for many racks: choose a template for each rack, then print everything in one go.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { VoucherCanvas, getSavedTemplates } from "../Offers/TemplateLibrary";
import { GlobalStyles } from "../Offers/TemplateLibrary/components/GlobalStyles";
import { fill, getJson } from "./ProductLabels";
import { fit, headlines, SIZES } from "./RackOfferSign";
import { RackApi, rackUrl } from "./rackApi";
import Sign, { SIGN_FONT } from "./RackSignArt";

const SAVED_KEY = "rackSignTemplates"; // { rackId: template id }, remembered on this device
const BUILT_IN = [["portrait", "Plain, portrait"], ["landscape", "Plain, landscape"]];

const remembered = () => {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY)) || {}; } catch { return {}; }
};
const hasOfferBox = (design) => (design.elements || []).some((el) => el.type === "text" && el.text.includes("{{OfferPrice}}"));

// One sheet of paper. A sign that is wider than it is tall is turned to fit upright paper,
// so the whole batch prints on one paper size.
// A plain landscape sign on A4 or A5 is not turned: it goes across the top half of an upright A4 sheet.
function Page({ paper, sheet, design, template, banner, headline, rackCode }) {
  const topHalf = !design && template === "landscape" && (paper.id === "a4" || paper.id === "a5");
  const wide = !topHalf && (design ? design.widthMM > design.heightMM : template === "landscape");
  const w = topHalf ? 210 : wide ? paper.h : paper.w; // 210 x 148 mm = A5 landscape
  const h = topHalf ? 148 : wide ? paper.w : paper.h;
  const turn = wide ? { transform: `translate(${paper.w}mm, 0) rotate(90deg)`, transformOrigin: "0 0" } : null;
  return (
    <div className="page" style={{ width: `${sheet.w}mm`, height: `${sheet.h}mm`, overflow: "hidden", position: "relative", background: "#fff" }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: `${w}mm`, height: `${h}mm`, ...turn }}>
        {design ? (
          <div className="art" style={{ width: "100%", height: "100%" }}>
            <VoucherCanvas
              idSuffix={`-sign-${rackCode}`}
              design={fill(design, {
                Barcode: design.codeTypes?.qrCode ? rackUrl(rackCode) : rackCode,
                OfferPrice: headline,
                OfferName: banner,
                RackCode: rackCode,
              })}
            />
          </div>
        ) : (
          <Sign size={{ w, h }} banner={banner} headline={headline} rackCode={rackCode} />
        )}
      </div>
    </div>
  );
}

const ART_CSS = ".art svg { display: block; width: 100%; height: 100%; }";

// fit each sign to its own size, which on the top half of A4 is smaller than the paper
const fitSign = (el) => fit(el, { w: parseFloat(el.style.width), h: parseFloat(el.style.height) });

export default function OfferSignBatchButton({ racks }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="au-btn rk-big" onClick={() => setOpen(true)}>Print offer signs</button>
      {open && <BatchDialog racks={racks.filter((r) => r.isActive)} onClose={() => setOpen(false)} />}
    </>
  );
}

function BatchDialog({ racks, onClose }) {
  const [rows, setRows] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [paperId, setPaperId] = useState("roll");
  const [banner, setBanner] = useState("Special discount");
  const [error, setError] = useState("");
  const [onlyPrintable, setOnlyPrintable] = useState(true);
  const [, setFontReady] = useState(false);
  const list = useRef(null);
  const paper = SIZES.find((s) => s.id === paperId);

  useEffect(() => {
    getSavedTemplates().then(setTemplates).catch(() => {});
    const load = async () => {
      const [offers, memberships] = await Promise.all([getJson("?onlyLive=true"), getJson("/product-memberships")]);
      const byBarcode = new Map(memberships.map((p) => [p.barcode, p]));
      const saved = remembered();
      // one rack that fails to load does not stop the others
      const results = await Promise.allSettled(racks.map((r) => RackApi.scan(r.id)));
      setRows(
        racks.map((rack, n) => {
          const res = results[n];
          const products = res.status === "fulfilled"
            ? res.value.items.map((i) => ({ product: byBarcode.get(i.barcode), mrp: Number(i.mrp) })).filter((p) => p.product)
            : [];
          const ideas = headlines(products, offers);
          return {
            rack,
            ideas,
            failed: res.status !== "fulfilled",
            headline: ideas[0] || "",
            on: ideas.length > 0,
            template: saved[rack.id] || "portrait",
          };
        })
      );
    };
    load().catch((e) => setError(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const designOf = (id) => templates.find((t) => String(t.id) === id);
  // a remembered template that has since been deleted falls back to the built-in one
  const templateOf = (row) => (designOf(row.template) || BUILT_IN.some(([id]) => id === row.template) ? row.template : "portrait");

  const change = (ids, values) => {
    setRows((old) => old.map((r) => (ids.includes(r.rack.id) ? { ...r, ...values } : r)));
    if (values.template) {
      localStorage.setItem(SAVED_KEY, JSON.stringify({ ...remembered(), ...Object.fromEntries(ids.map((id) => [id, values.template])) }));
    }
  };
  // read from the racks prop, so a list that was just saved is picked up when it reloads
  const printable = new Set(racks.filter((r) => r.isSignPrintable).map((r) => r.id));
  const shown = (rows || []).filter((r) => !onlyPrintable || printable.has(r.rack.id));
  const shownIds = shown.map((r) => r.rack.id);
  // only racks on screen are printed
  const chosen = shown.filter((r) => r.on && r.headline.trim());

  // A5 landscape signs are printed on A4, so then the whole batch uses A4 sheets
  const onA4 = paperId === "a5" && chosen.some((r) => templateOf(r) === "landscape");
  const sheet = onA4 ? SIZES.find((s) => s.id === "a4") : paper;

  const page = (row) => (
    <Page paper={paper} sheet={sheet} design={designOf(row.template)} template={templateOf(row)} banner={banner} headline={row.headline} rackCode={row.rack.rackCode} />
  );

  useEffect(() => {
    document.fonts?.load("900 16px Poppins").then(() => setFontReady(true)).catch(() => {});
  }, [rows === null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    list.current?.querySelectorAll(".sign").forEach(fitSign);
  });

  const options = (
    <>
      {BUILT_IN.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      {templates.map((t) => <option key={t.id} value={String(t.id)}>{t.name} ({t.widthMM} × {t.heightMM} mm)</option>)}
    </>
  );

  const print = () => {
    // fonts used by the chosen design studio templates
    const families = new Set(
      chosen.flatMap((r) => designOf(r.template)?.elements || []).map((el) => el.font?.match(/'([^']+)'/)?.[1]).filter(Boolean)
    );
    const links = [SIGN_FONT, ...[...families].map((f) => `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f)}`)]
      .map((href) => `<link rel="stylesheet" href="${href}">`)
      .join("");

    document.getElementById("sign-print-frame")?.remove();
    const frame = document.createElement("iframe");
    frame.id = "sign-print-frame";
    frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${sheet.w}mm;height:${sheet.h}mm;border:0`;
    frame.onload = async () => {
      await frame.contentDocument.fonts.load("900 16px Poppins").catch(() => {});
      await frame.contentDocument.fonts.ready;
      frame.contentDocument.querySelectorAll(".sign").forEach(fitSign);
      frame.contentWindow.focus();
      frame.contentWindow.print();
    };
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>Offer signs</title>${links}<style>
      @page { size: ${sheet.w}mm ${sheet.h}mm; margin: 0; }
      html, body { margin: 0; padding: 0; }
      .page { break-after: page; contain: strict; } .page:last-child { break-after: auto; }
      ${ART_CSS}
    </style></head><body>${chosen.map((r) => renderToStaticMarkup(page(r))).join("")}</body></html>`;
    document.body.appendChild(frame);
  };

  const zoom = 90 / ((sheet.w * 96) / 25.4); // thumbnails are 90 px wide

  return createPortal(
    <>
      <GlobalStyles />
      <style>{ART_CSS}</style>
      <link rel="stylesheet" href={SIGN_FONT} />
      <div className="au" style={{ position: "fixed", inset: 0, zIndex: 900, overflow: "auto" }}>
        <main className="au-main">
          <button type="button" className="au-btn rk-back" onClick={onClose}>← Close</button>
          <h1>Offer signs for all racks</h1>

          <div className="au-moverow">
            <input className="au-input" value={banner} maxLength={28} onChange={(e) => setBanner(e.target.value)} aria-label="Banner text" placeholder="Banner text" />
            <select className="au-input" value={paperId} onChange={(e) => setPaperId(e.target.value)} aria-label="Paper size">
              {SIZES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select className="au-input" value="" onChange={(e) => e.target.value && change(shownIds, { template: e.target.value })} aria-label="Use one template for every rack shown">
              <option value="">Use one template for every rack shown…</option>
              {options}
            </select>
          </div>

          <div className="rk-actions">
            <button type="button" className="au-btn" onClick={() => change(shownIds, { on: true })}>Select all</button>
            <button type="button" className="au-btn" onClick={() => change(shownIds, { on: false })}>Unselect all</button>
          </div>
          <div className="au-selbar">
            <label>
              <input type="checkbox" checked={onlyPrintable} onChange={(e) => setOnlyPrintable(e.target.checked)} /> Only printable racks ({printable.size})
            </label>
          </div>

          {error && <div className="au-banner au-banner-warn">{error}</div>}
          {!rows && !error && <p className="au-muted">Loading racks…</p>}

          {rows && onlyPrintable && !shown.length && (
            <p className="au-muted">No printable racks. Add them with “Printable racks”, or untick the filter to see all racks.</p>
          )}

          <div ref={list}>
            {shown.map((row) => (
              <div key={row.rack.id} className="rk-signrow">
                <div className="rk-info">
                  <label>
                    <input type="checkbox" checked={row.on} onChange={(e) => change([row.rack.id], { on: e.target.checked })} />{" "}
                    <strong>{row.rack.rackCode}</strong> {row.rack.rackName}
                  </label>
                  <input className="au-input" list={`ideas-${row.rack.id}`} value={row.headline} maxLength={24} aria-label={`Offer for rack ${row.rack.rackCode}`} placeholder="Type an offer to print this rack"
                    onChange={(e) => change([row.rack.id], { headline: e.target.value, on: !!e.target.value.trim() })} />
                  <datalist id={`ideas-${row.rack.id}`}>{row.ideas.map((i) => <option key={i} value={i} />)}</datalist>
                  {row.ideas.length > 1 && (
                    <div className="rk-actions">
                      {row.ideas.map((i) => (
                        <button key={i} type="button" className={row.headline === i ? "au-btn au-btn-primary" : "au-btn"} onClick={() => change([row.rack.id], { headline: i, on: true })}>{i}</button>
                      ))}
                    </div>
                  )}
                  <select className="au-input" value={templateOf(row)} onChange={(e) => change([row.rack.id], { template: e.target.value })} aria-label={`Template for rack ${row.rack.rackCode}`}>
                    {options}
                  </select>
                  {row.failed && <span className="rk-bad">This rack could not be loaded. Close and open again.</span>}
                  {!row.failed && !row.ideas.length && <span className="au-muted">No running offer on this rack.</span>}
                  {designOf(row.template) && !hasOfferBox(designOf(row.template)) && (
                    <span className="rk-bad">This template has no {"{{OfferPrice}}"} box, so the offer will not print.</span>
                  )}
                </div>
                {row.headline.trim() && (
                  <div style={{ width: 90, height: (90 * sheet.h) / sheet.w, border: "1px solid #ccc", overflow: "hidden", flex: "none" }}>
                    <div style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}>{page(row)}</div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="rk-actions">
            <button type="button" className="au-btn au-btn-primary rk-big" disabled={!chosen.length} onClick={print}>
              Print {chosen.length} sign{chosen.length === 1 ? "" : "s"}
            </button>
          </div>
        </main>
      </div>
    </>,
    document.body
  );
}