import { useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { qty } from "../Audit/api";
import { Card, ErrorBox, Field, FindBar, Loading, Modal, ScanButton, useLoad, useToast } from "../Audit/ui";
import { parseRackCode, RACK_BASE, RackApi } from "./rackApi";
import ProductLabelsButton from "./ProductLabels";
import ProductMovement from "./ProductMovement";
import { findRack, RackScanBox } from "./RackScanBox";
import OfferSignButton from "./RackOfferSign";
import OfferSignBatchButton from "./RackSignBatch";
import PrintableRacksButton from "./RackPrintable";
import { LocateResult, RackPrintSheet, RackQr, RackShell, rackPlace, RackTotal, useBarcodeSearch } from "./rackUi";

const HOME = `${RACK_BASE}/manage`;
const ALL_RACKS = { to: HOME, label: "All racks" };
const rackLabel = (r) => (r.rackName ? `${r.rackCode} (${r.rackName})` : r.rackCode);

// ═════════════ Manager home: Racks | Add products | Find a product ═════════════
export function RackHome() {
  const { data, error, loading, reload } = useLoad(() => RackApi.getRacks());
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "racks";
  const rackId = Number(params.get("rack")) || 0;
  const open = (nextTab, id) => {
    setParams(id ? { tab: nextTab, rack: id } : { tab: nextTab }, { replace: true });
    reload(); // product counts may have changed
  };

  const racks = data || [];
  const chosen = racks.find((r) => r.id === rackId && r.isActive);
  const tabs = [["racks", "Racks"], ["add", "Add products"], ["move", "Product movement"], ["find", "Find a product"]];

  return (
    <RackShell admin title="Racks">
      <nav className="rk-tabs">
        {tabs.map(([key, label]) => (
          <button key={key} className={tab === key ? "on" : ""} aria-current={tab === key ? "page" : undefined} onClick={() => open(key)}>
            {label}
          </button>
        ))}
      </nav>

      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loading /> : (
        <>
          {tab === "racks" && <RacksTab racks={racks} onAdd={(id) => open("add", id)} onChanged={reload} />}

          {tab === "add" && (
            racks.length === 0 ? (
              <Card>
                <p>First make a rack. Then you can add products to it.</p>
                <button className="au-btn au-btn-primary rk-big" onClick={() => open("racks")}>Go to Racks</button>
              </Card>
            ) : !chosen ? (
              <Card title="Step 1: Scan the rack you are filling">
                <RackScanBox racks={racks} onPick={(r) => open("add", r.id)} />
                <p className="au-muted">No label? Tap the rack:</p>
                <div className="rk-grid">
                  {racks.filter((r) => r.isActive).map((r) => (
                    <button key={r.id} className="rk-tile rk-pick" onClick={() => open("add", r.id)}>
                      <span className="rk-code">{r.rackCode}</span>
                      <span>{r.rackName}</span>
                    </button>
                  ))}
                </div>
              </Card>
            ) : (
              <>
                <div className="au-banner">
                  <div>Filling rack <span className="au-codebox">{chosen.rackCode}</span> <strong>{chosen.rackName}</strong></div>
                  <button className="au-btn" onClick={() => open("add")}>Choose another rack</button>
                </div>
                {/* key: start fresh when the rack changes */}
                <RackProducts key={chosen.id} rackId={chosen.id} racks={racks} onRackScan={(r) => open("add", r.id)} />
              </>
            )
          )}

          {tab === "move" && <ProductMovement racks={racks} onMoved={reload} />}

          {tab === "find" && <FindTab />}
        </>
      )}
    </RackShell>
  );
}

function RacksTab({ racks, onAdd, onChanged }) {
  const nav = useNavigate();
  const [show, setShow] = useState(false);
  const [form, setForm] = useState({ rackCode: "", rackName: "", godown: "", section: "", description: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [printing, setPrinting] = useState(null); // racks to print
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const create = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await RackApi.createRack(form);
      nav(`${HOME}/${r.rackId}`);
    } catch (x) { setErr(x); setBusy(false); }
  };

  return (
    <>
      <div className="rk-actions">
        <button className="au-btn au-btn-primary rk-big" onClick={() => setShow(!show)}>{show ? "Cancel" : "+ Make a new rack"}</button>
        {racks.length > 0 && <button className="au-btn rk-big" onClick={() => setPrinting(racks)}>Print all labels</button>}
        {racks.length > 0 && <OfferSignBatchButton racks={racks} />}
        {racks.length > 0 && <PrintableRacksButton racks={racks} onChanged={onChanged} />}
      </div>

      {show && (
        <Card title="New rack">
          <form className="au-form" onSubmit={create}>
            <Field label="Rack number" hint="The short number written on the shelf, for example R-A1.">
              <input className="au-input au-code" value={form.rackCode} maxLength={50} onChange={set("rackCode")} required autoFocus />
            </Field>
            <Field label="What is kept here? (optional)">
              <input className="au-input" value={form.rackName} maxLength={100} onChange={set("rackName")} placeholder="Men's T-shirts" />
            </Field>
            <details>
              <summary>More details (optional)</summary>
              <Field label="Godown"><input className="au-input" value={form.godown} onChange={set("godown")} /></Field>
              <Field label="Section"><input className="au-input" value={form.section} onChange={set("section")} placeholder="Aisle 2, shelf 3" /></Field>
              <Field label="Notes"><textarea className="au-input" rows={2} value={form.description} onChange={set("description")} /></Field>
            </details>
            <ErrorBox error={err} />
            <button className="au-btn au-btn-primary rk-big" disabled={busy}>{busy ? "Saving…" : "Save rack"}</button>
          </form>
        </Card>
      )}

      {racks.length === 0 ? (
        <Card><p>No racks yet. Tap “Make a new rack” to begin.</p></Card>
      ) : (
        <div className="rk-grid">
          {racks.map((r) => (
            <div key={r.id} className="rk-tile">
              <span className="rk-code">{r.rackCode}</span>
              <strong>{r.rackName || "No name"}</strong>
              <span className="au-muted">{[r.godown, r.section].filter(Boolean).join(", ")}</span>
              <span className="au-muted">{r.productCount} {r.productCount === 1 ? "product" : "products"}</span>
              {r.isActive && <button className="au-btn au-btn-primary" onClick={() => onAdd(r.id)}>Add products</button>}
              <Link className="au-btn" to={`${HOME}/${r.id}`}>Open rack</Link>
              <button className="au-btn au-btn-ghost" onClick={() => setPrinting([r])}>Print label</button>
              <ProductLabelsButton rack={r} />
              <OfferSignButton rack={r} />
            </div>
          ))}
        </div>
      )}

      <Mismatches />

      {printing && <RackPrintSheet racks={printing} onDone={() => setPrinting(null)} />}
    </>
  );
}

// Every place where the physical count is higher than the system allows.
function Mismatches() {
  const { data, error, reload } = useLoad(() => RackApi.mismatches());
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data?.length) return null;
  return (
    <details className="rk-more">
      <summary className="rk-bad">Stock mismatches ({data.length})</summary>
      {data.map((m) => (
        <div key={`${m.rackId}-${m.barcode}`} className="rk-product">
          <div className="rk-info">
            <strong>{m.productName || m.barcode}</strong>
            <span className="au-muted">{m.barcode}</span>
            <span>Counted {qty(m.physicalQuantity)} · system {qty(m.rackQuantity)} on this rack · total stock {qty(m.stock)}</span>
          </div>
          <Link className="au-btn" to={`${HOME}/${m.rackId}`}>Rack {m.rackCode}</Link>
        </div>
      ))}
    </details>
  );
}

function FindTab() {
  const { result, error, loading, search } = useBarcodeSearch();
  return (
    <Card title="Where is this product?">
      <p className="au-muted">Scan or type the barcode.</p>
      <FindBar onFind={search} placeholder="Barcode" />
      {loading && <Loading what="Looking it up…" />}
      <ErrorBox error={error} />
      {result && (
        <>
          <h3>{result.product.productName}</h3>
          <LocateResult result={result} rackHref={(r) => `${HOME}/${r.id}`} />
        </>
      )}
    </Card>
  );
}

// ═════════════ Scan products onto one rack, and change the rack of each ═════════════
function RackProducts({ rackId, racks, onRackScan }) {
  const view = useLoad(() => RackApi.scan(rackId), [rackId]);
  const [barcode, setBarcode] = useState("");
  const [count, setCount] = useState("");
  const [done, setDone] = useState("");
  const [actErr, setActErr] = useState(null);
  const [pending, setPending] = useState(0);
  const [moving, setMoving] = useState(null); // product whose rack is being changed
  const [editing, setEditing] = useState(null); // product whose quantity is being changed
  const queue = useRef(Promise.resolve());

  const here = racks.find((r) => r.id === rackId);
  const others = racks.filter((r) => r.id !== rackId && r.isActive);

  // Every scan is queued, so quick scanning never loses a product.
  const add = (raw) => {
    const code = String(raw).trim();
    if (!code) return;
    // A rack label scanned here switches to that rack.
    if (parseRackCode(code)) {
      const rack = findRack(racks, code);
      setBarcode("");
      if (!rack) return setActErr(new Error("That rack was not found."));
      return onRackScan(rack);
    }
    const quantity = count === "" ? undefined : Number(count);
    setBarcode(""); setCount(""); setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      setActErr(null); setDone("");
      let p;
      try {
        p = await RackApi.findByBarcode(code);
        const others = p.racks.filter((x) => x.id !== rackId);
        const had = p.racks.find((x) => x.id === rackId)?.rackQuantity;
        const r = await RackApi.assignProducts(rackId, [{ barcode: p.barcode, quantity }]);
        const now = r.items[0].quantity;
        const counted = r.items[0].physicalQuantity;
        const left = p.quantity - others.reduce((n, x) => n + Math.max(x.rackQuantity, 0), 0) - now;
        setDone(
          (quantity === undefined && had > 0
            ? `${p.productName} is already on this rack: ${now}. Use “Change quantity” to edit it.`
            : `Added ${p.productName}. ${now} on this rack.`) +
          (left > 0 ? ` ${left} more can go on another rack.` : "") +
          (counted != null ? ` Mismatch: ${counted} physically counted.` : "")
        );
        view.reload();
      } catch (e) {
        const where = p?.racks.filter((x) => x.id !== rackId).map((x) => `${x.rackCode} (${x.rackQuantity})`).join(", ");
        setActErr(new Error(`Barcode ${code} was not added. ${e.message}${where ? ` It is on ${where}.` : ""}`));
      } finally {
        setPending((n) => n - 1);
      }
    });
  };

  const remove = async (item) => {
    if (!window.confirm(`Remove ${item.productName} from this rack?`)) return;
    setActErr(null); setDone("");
    try {
      await RackApi.assignProducts(rackId, [{ barcode: item.barcode, remove: true }]);
      setDone(`Removed ${item.productName}.`);
      view.reload();
    } catch (e) { setActErr(e); }
  };

  const items = view.data?.items || [];

  return (
    <>
      <Card title="Scan a product">
        <form className="au-form" onSubmit={(e) => { e.preventDefault(); add(barcode); }}>
          <ScanButton onScan={add} className="au-btn au-btn-primary rk-big">Scan with camera</ScanButton>
          <Field label="Or type the barcode">
            <input className="au-input au-input-big" value={barcode} onChange={(e) => setBarcode(e.target.value)} autoComplete="off" autoFocus />
          </Field>
          <Field label="How many? (leave empty if not sure)">
            <input className="au-input" type="number" min="1" step="1" value={count} onChange={(e) => setCount(e.target.value)} />
          </Field>
          <button className="au-btn rk-big" disabled={!barcode.trim()}>Add to this rack</button>
        </form>
        <div aria-live="polite">
          {pending > 0 && <p className="au-muted">Adding…</p>}
          {done && <div className="rk-done">✓ {done}</div>}
        </div>
        <ErrorBox error={actErr} />
      </Card>

      <Card title={`Products on this rack (${items.length})`}>
        <ErrorBox error={view.error} onRetry={view.reload} />
        {view.loading && !view.data ? <Loading /> : items.length === 0 ? (
          <p className="au-muted">Nothing here yet. Scan the first product.</p>
        ) : (
          items.map((i) => (
            <div key={i.barcode} className="rk-product">
              <div className="rk-info">
                <strong>{i.productName}</strong>
                <span className="au-muted">{[i.barcode, i.size && `Size ${i.size}`, i.colour].filter(Boolean).join(" · ")}</span>
                <span>On rack: <strong>{qty(i.rackQuantity)}</strong></span>
                {i.physicalQuantity != null && <span className="rk-bad">Physically counted: {qty(i.physicalQuantity)}</span>}
              </div>
              <div className="rk-actions">
                <button className="au-btn au-btn-primary" onClick={() => setMoving(i)}>Change rack</button>
                <button className="au-btn" onClick={() => setEditing(i)}>Change quantity</button>
                <button className="au-btn au-btn-ghost" onClick={() => remove(i)}>Remove</button>
              </div>
            </div>
          ))
        )}
        {items.length > 0 && <RackTotal items={items} />}
      </Card>

      {editing && (
        <ChangeQuantity
          item={editing}
          rackId={rackId}
          onClose={() => setEditing(null)}
          onSaved={(n, counted) => {
            setDone(`${editing.productName}: ${n} on this rack.` + (counted != null ? ` Mismatch: ${counted} physically counted.` : ""));
            setActErr(null);
            setEditing(null);
            view.reload();
          }}
        />
      )}

      {moving && (
        <ChangeRack
          item={moving}
          from={here}
          racks={others}
          onClose={() => setMoving(null)}
          onMoved={(to) => {
            setDone(`Moved ${moving.productName} to rack ${to.rackCode}.`);
            setActErr(null);
            setMoving(null);
            view.reload();
          }}
        />
      )}
    </>
  );
}

function ChangeRack({ item, from, racks, onClose, onMoved }) {
  const [count, setCount] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const move = async (to) => {
    setBusy(true); setErr(null);
    try {
      await RackApi.moveProduct(from.id, to.id, item.barcode, count === "" ? undefined : Number(count));
      onMoved(to);
    } catch (e) { setErr(e); setBusy(false); }
  };

  return (
    <Modal title={`Move ${item.productName}`} onClose={onClose}>
      {item.rackQuantity > 1 && (
        <Field label={`How many? Leave empty to move all ${item.rackQuantity}`}>
          <input className="au-input" type="number" min="1" max={item.rackQuantity} value={count} onChange={(e) => setCount(e.target.value)} />
        </Field>
      )}
      {racks.length === 0 ? (
        <p className="au-muted">There is no other rack. Make one first.</p>
      ) : (
        <>
          <RackScanBox racks={racks} onPick={(r) => !busy && move(r)} label="Scan the new rack label" />
          <p className="au-muted">Or tap the new rack:</p>
        </>
      )}
      <div className="rk-grid">
        {racks.map((r) => (
          <button key={r.id} className="rk-tile rk-pick" disabled={busy} onClick={() => move(r)}>
            <span className="rk-code">{r.rackCode}</span>
            <span>{r.rackName}</span>
          </button>
        ))}
      </div>
      <ErrorBox error={err} />
    </Modal>
  );
}

function ChangeQuantity({ item, rackId, onClose, onSaved }) {
  const [count, setCount] = useState(String(item.physicalQuantity ?? item.rackQuantity));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const r = await RackApi.assignProducts(rackId, [{ barcode: item.barcode, quantity: Number(count) }]);
      onSaved(r.items[0].quantity, r.items[0].physicalQuantity);
    } catch (x) { setErr(x); setBusy(false); }
  };

  return (
    <Modal title={item.productName} onClose={onClose}>
      <form className="au-form" onSubmit={save}>
        <Field label="How many are on this rack?">
          <input className="au-input au-input-big" type="number" min="1" step="1" value={count} onChange={(e) => setCount(e.target.value)} required autoFocus />
        </Field>
        <button className="au-btn au-btn-primary rk-big" disabled={busy}>Save</button>
        <ErrorBox error={err} />
      </form>
    </Modal>
  );
}

// ═════════════ Manager: one rack ═════════════
export function RackDetail() {
  const id = Number(useParams().rackId);
  const nav = useNavigate();
  const { data, error, loading, reload } = useLoad(() => RackApi.getRacks(), [id]);
  const [moveTo, setMoveTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [actErr, setActErr] = useState(null);
  const [version, setVersion] = useState(0); // reloads the product list after "move all"

  if (loading && !data) return <RackShell admin title="Rack" back={ALL_RACKS}><Loading /></RackShell>;
  if (error) return <RackShell admin title="Rack" back={ALL_RACKS}><ErrorBox error={error} onRetry={reload} /></RackShell>;
  const rack = data.find((r) => r.id === id);
  if (!rack) return <RackShell admin title="Rack" back={ALL_RACKS}><p>This rack was not found.</p></RackShell>;

  const moveEverything = async () => {
    const to = data.find((r) => r.id === Number(moveTo));
    if (!window.confirm(`Move every product from ${rack.rackCode} to ${to.rackCode}?`)) return;
    setBusy(true); setActErr(null);
    try {
      await RackApi.moveAll(id, to.id);
      setMoveTo("");
      setVersion((v) => v + 1);
    } catch (e) { setActErr(e); } finally { setBusy(false); }
  };

  const removeRack = async () => {
    if (!window.confirm(`Delete rack ${rack.rackCode}? Its products stay in the system but are left without a rack.`)) return;
    setBusy(true); setActErr(null);
    try {
      await RackApi.deleteRack(id);
      nav(HOME, { replace: true });
    } catch (e) { setActErr(e); setBusy(false); }
  };

  return (
    <RackShell admin title={`Rack ${rackLabel(rack)}`} subtitle={rackPlace(rack) || undefined} back={ALL_RACKS}>
      {rack.isActive ? (
        <RackProducts key={`${id}-${version}`} rackId={id} racks={data} onRackScan={(r) => nav(`${HOME}/${r.id}`)} />
      ) : (
        <Card><p>This rack is switched off, so products cannot be added to it.</p></Card>
      )}

      <Card title="Rack label"><RackQr rack={rack} /></Card>
      <Card title="Labels and signs">
        <div className="rk-actions">
          <ProductLabelsButton rack={rack} />
          <OfferSignButton rack={rack} />
        </div>
      </Card>

      <details className="rk-more">
        <summary>More options</summary>
        <div className="rk-actions">
          <select className="au-input" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="Move all products to">
            <option value="">Move all products to…</option>
            {data.filter((r) => r.id !== id && r.isActive).map((r) => <option key={r.id} value={r.id}>{rackLabel(r)}</option>)}
          </select>
          <button className="au-btn" disabled={!moveTo || busy} onClick={moveEverything}>Move all</button>
        </div>
        <button className="au-btn au-btn-danger" disabled={busy} onClick={removeRack}>Delete this rack</button>
        <ErrorBox error={actErr} />
      </details>
    </RackShell>
  );
}
