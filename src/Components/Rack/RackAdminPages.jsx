import { useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { qty } from "../Audit/api";
import { Card, ErrorBox, Field, FindBar, Loading, Modal, ScanButton, useLoad, useToast } from "../Audit/ui";
import { RACK_BASE, RackApi } from "./rackApi";
import { LocateModal, RackPrintSheet, RackQr, RackShell, rackPlace } from "./rackUi";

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
    setParams(id ? { tab: nextTab, rack: id } : { tab: nextTab });
    reload(); // product counts may have changed
  };

  const racks = data || [];
  const chosen = racks.find((r) => r.id === rackId && r.isActive);
  const tabs = [["racks", "Racks"], ["add", "Add products"], ["find", "Find a product"]];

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
          {tab === "racks" && <RacksTab racks={racks} onAdd={(id) => open("add", id)} />}

          {tab === "add" && (
            racks.length === 0 ? (
              <Card>
                <p>First make a rack. Then you can add products to it.</p>
                <button className="au-btn au-btn-primary rk-big" onClick={() => open("racks")}>Go to Racks</button>
              </Card>
            ) : !chosen ? (
              <Card title="Step 1: Which rack are you filling?">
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
                <RackProducts key={chosen.id} rackId={chosen.id} racks={racks} />
              </>
            )
          )}

          {tab === "find" && <FindTab />}
        </>
      )}
    </RackShell>
  );
}

function RacksTab({ racks, onAdd }) {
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
            </div>
          ))}
        </div>
      )}

      {printing && <RackPrintSheet racks={printing} onDone={() => setPrinting(null)} />}
    </>
  );
}

function FindTab() {
  const [toast, notify] = useToast();
  const [found, setFound] = useState(null);
  const locate = async (code) => {
    try { setFound(await RackApi.locate(code)); } catch (e) { notify(e.message, "err"); }
  };
  return (
    <Card title="Where is this product?">
      {toast}
      <p className="au-muted">Scan or type the barcode.</p>
      <FindBar onFind={locate} placeholder="Barcode" />
      {found && <LocateModal result={found} rackHref={(r) => `${HOME}/${r.id}`} onClose={() => setFound(null)} />}
    </Card>
  );
}

// ═════════════ Scan products onto one rack, and change the rack of each ═════════════
function RackProducts({ rackId, racks }) {
  const view = useLoad(() => RackApi.scan(rackId), [rackId]);
  const [barcode, setBarcode] = useState("");
  const [count, setCount] = useState("");
  const [done, setDone] = useState("");
  const [actErr, setActErr] = useState(null);
  const [pending, setPending] = useState(0);
  const [moving, setMoving] = useState(null); // product whose rack is being changed
  const queue = useRef(Promise.resolve());

  const here = racks.find((r) => r.id === rackId);
  const others = racks.filter((r) => r.id !== rackId && r.isActive);

  // Every scan is queued, so quick scanning never loses a product.
  const add = (raw) => {
    const code = String(raw).trim();
    if (!code) return;
    const quantity = count === "" ? undefined : Number(count);
    setBarcode(""); setCount(""); setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      setActErr(null); setDone("");
      try {
        const p = await RackApi.findByBarcode(code);
        const r = await RackApi.assignProducts(rackId, [{ barcode: p.barcode, quantity }]);
        const also = p.racks.filter((x) => x.id !== rackId).map((x) => x.rackCode).join(", ");
        setDone(`Added ${p.productName}. ${r.items[0].quantity} on this rack.${also ? ` It is also listed on ${also}.` : ""}`);
        view.reload();
      } catch (e) {
        setActErr(new Error(`Barcode ${code} was not added. ${e.message}`));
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
              </div>
              <div className="rk-actions">
                <button className="au-btn au-btn-primary" onClick={() => setMoving(i)}>Change rack</button>
                <button className="au-btn au-btn-ghost" onClick={() => remove(i)}>Remove</button>
              </div>
            </div>
          ))
        )}
      </Card>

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
      <p>Tap the new rack:</p>
      {racks.length === 0 && <p className="au-muted">There is no other rack. Make one first.</p>}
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
      nav(HOME);
    } catch (e) { setActErr(e); setBusy(false); }
  };

  return (
    <RackShell admin title={`Rack ${rackLabel(rack)}`} subtitle={rackPlace(rack) || undefined} back={ALL_RACKS}>
      {rack.isActive ? (
        <RackProducts key={`${id}-${version}`} rackId={id} racks={data} />
      ) : (
        <Card><p>This rack is switched off, so products cannot be added to it.</p></Card>
      )}

      <Card title="Rack label"><RackQr rack={rack} /></Card>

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
