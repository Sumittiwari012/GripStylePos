import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Card, ErrorBox, FindBar, Loading, ScanButton, ScanDialog, useLoad, useToast } from "../Audit/ui";
import { parseRackCode, rackPath, RACK_BASE, RackApi } from "./rackApi";
import { LocateResult, RackShell, rackPlace, StockTable, useBarcodeSearch } from "./rackUi";

// ═════════════ /rack/scan : scan anything ═════════════
// The camera opens at once. One scan does the right thing:
//   rack QR code    -> opens that rack
//   product barcode -> shows its quantity and which rack it is on, then "Scan next"
export function RackScan() {
  const nav = useNavigate();
  const found = useBarcodeSearch();
  const [scanning, setScanning] = useState(!found.code); // coming Back shows the result, not the camera
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState(null);
  const [scope, setScope] = useState("barcode"); // typed entry: "barcode" | "rack"
  const [typed, setTyped] = useState("");
  const { result } = found;
  const busy = opening || found.loading;
  const error = openError || found.error;

  const findBarcode = (code) => {
    setOpenError(null);
    found.search(code);
  };

  const openByCode = async (code) => {
    setOpening(true);
    setOpenError(null);
    found.search("");
    try {
      const r = await RackApi.byCode(code);
      nav(rackPath(r.rackCode));
    } catch (e) {
      setOpenError(e);
      setOpening(false);
    }
  };

  const onDetect = (code) => {
    setScanning(false);
    const rackCode = parseRackCode(code);
    if (rackCode) nav(rackPath(rackCode));
    else findBarcode(code);
  };

  const submitTyped = (e) => {
    e.preventDefault();
    const v = typed.trim();
    if (!v) return;
    if (scope === "rack") openByCode(v);
    else findBarcode(v);
  };

  const next = () => {
    found.search("");
    setOpenError(null);
    setScanning(true);
  };

  return (
    <RackShell title="Scan" subtitle="Scan a product barcode to see where it is, or a rack QR code to see what is on it.">
      {busy && <Loading what="Looking it up…" />}
      <ErrorBox error={error} />
      {result && (
        <Card title={result.product.productName}>
          <LocateResult result={result} rackHref={(r) => rackPath(r.rackCode)} />
        </Card>
      )}
      {!scanning && !busy && (
        <div className="au-row">
          <button className="au-btn au-btn-primary" onClick={next}>{result || error ? "Scan next" : "Start scanning"}</button>
        </div>
      )}
      {!scanning && (
        <Card title="Type it instead">
          <div className="au-seg" role="group" aria-label="What to look up">
            <button type="button" className={scope === "barcode" ? "on" : ""} onClick={() => setScope("barcode")}>Product barcode</button>
            <button type="button" className={scope === "rack" ? "on" : ""} onClick={() => setScope("rack")}>Rack code</button>
          </div>
          <form className="au-scanrow" style={{ marginTop: ".6rem" }} onSubmit={submitTyped}>
            <input
              className="au-input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={scope === "barcode" ? "Type a barcode" : "Type the rack code, e.g. R-A1"}
              aria-label={scope === "barcode" ? "Barcode" : "Rack code"}
              autoComplete="off"
            />
            <button className="au-btn au-btn-primary" disabled={!typed.trim() || busy}>{scope === "barcode" ? "Find" : "Open"}</button>
          </form>
        </Card>
      )}
      {scanning && <ScanDialog onClose={() => setScanning(false)} onDetect={onDetect} />}
    </RackShell>
  );
}

// No login on these two pages. Anyone with a rack's QR code can see what is on it.

// ═════════════ /rack : scan a rack QR code, or find which rack a barcode is on ═════════════
export function RackFind() {
  const nav = useNavigate();
  const [toast, notify] = useToast();
  const found = useBarcodeSearch();
  const [typed, setTyped] = useState("");

  const openRack = (text) => {
    const code = parseRackCode(text);
    if (!code) return notify("That is not a rack QR code.", "err");
    nav(rackPath(code));
  };

  const openByCode = async (code) => {
    try {
      const r = await RackApi.byCode(code);
      nav(rackPath(r.rackCode));
    } catch (e) {
      notify(e.message, "err");
    }
  };

  return (
    <RackShell title="Check a rack" subtitle="See what is on a rack and how many are on it.">
      {toast}

      <Card title="Scan">
        <p className="au-muted">Scan a product barcode to see where it is, or a rack QR code to see what is on it.</p>
        <div className="au-row">
          <Link className="au-btn au-btn-primary" to={`${RACK_BASE}/scan`}>Open scanner</Link>
          <ScanButton onScan={(c) => openRack(c)} className="au-btn">Scan rack QR code only</ScanButton>
        </div>
        <form className="au-scanrow" style={{ marginTop: ".8rem" }} onSubmit={(e) => { e.preventDefault(); openByCode(typed.trim()); }}>
          <input
            className="au-input"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Or type the rack code"
            aria-label="Rack code"
          />
          <button className="au-btn" disabled={!typed.trim()}>Open</button>
        </form>
      </Card>

      <Card title="Find a product">
        <p className="au-muted">Type or scan a product barcode to see which rack it is on.</p>
        <FindBar onFind={found.search} placeholder="Type or scan a barcode" />
        {found.loading && <Loading what="Looking it up…" />}
        <ErrorBox error={found.error} />
        {found.result && (
          <>
            <h3>{found.result.product.productName}</h3>
            <LocateResult result={found.result} rackHref={(r) => rackPath(r.rackCode)} />
          </>
        )}
      </Card>
    </RackShell>
  );
}

// ═════════════ /rack/:rackCode : one rack and its products ═════════════
export function RackView() {
  const { rackCode } = useParams();
  // The address holds the rack code. Old QR codes that hold a rack number still work.
  const { data, error, loading, reload } = useLoad(async () => {
    let id;
    try {
      id = (await RackApi.byCode(rackCode)).id;
    } catch (e) {
      if (e.status === 0 || !/^\d+$/.test(rackCode)) throw e;
      id = rackCode;
    }
    return RackApi.scan(id);
  }, [rackCode]);
  const back = { to: RACK_BASE, label: "Check another rack" };

  if (loading && !data) return <RackShell title="Rack" back={back}><Loading /></RackShell>;
  if (error) return <RackShell title="Rack" back={back}><ErrorBox error={error} onRetry={reload} /></RackShell>;

  const { rack, items } = data;

  return (
    <RackShell
      title={rack.rackName || `Rack ${rack.rackCode}`}
      subtitle={rackPlace(rack) || undefined}
      back={back}
      actions={<button className="au-btn" onClick={reload}>Refresh</button>}
    >
      <div className="au-banner">
        <div>
          <span className="au-codebox">{rack.rackCode}</span>
          <span className="au-chip">{items.length} products</span>
        </div>
      </div>
      <Card title="Products">
        <StockTable items={items} />
      </Card>
    </RackShell>
  );
}
