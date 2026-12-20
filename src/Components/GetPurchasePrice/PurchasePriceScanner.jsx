import { useCallback, useEffect, useRef, useState } from "react";
import { getJson } from "../Store/storeApi";
import "./purchasePriceScanner.css";

// "Purchase price" section of the store panel (used by StorePanel.jsx; /purchase-price in App.jsx is optional).
// Lives in Components/GetPurchasePrice/.
//
// Two cards, using endpoints of ProductController:
//   1. Scan a barcode
//        GET api/Product/GetPurchasePrice/{barcode}
//   2. Browse by category -> sub-category (the sub-category list follows the chosen category)
//        GET api/Product/GetCategoryOptions
//        GET api/Product/GetSubCategoryOptions?categoryId=
//        GET api/Product/GetPurchasePriceBySubCategory/{id}?inStockOnly=
//
// A hardware scanner types the barcode and presses Enter, which submits the form.
// The Camera button scans with @zxing/browser (works in any modern browser, loaded only when needed).
// Install once:  npm i @zxing/browser @zxing/library
// The camera needs https (or localhost) and the browser's camera permission.
//
// Price rule (done by the server): every purchase-batch price when the product has batches, otherwise the
// product's own purchase price. "source" says which one was used.

const money = (n) => Number(n).toLocaleString("en-IN", { style: "currency", currency: "INR" });
const qtyText = (n) => (n == null ? "–" : Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 }));

/* ───────────────────────── 1. scan a barcode ───────────────────────── */

function BarcodeLookup() {
  const [barcode, setBarcode] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [cameraOn, setCameraOn] = useState(false);
  const [cameraMsg, setCameraMsg] = useState("");

  const inputRef = useRef(null);
  const videoRef = useRef(null);
  const requestRef = useRef(0); // ignores a slow reply when a newer scan has been made

  const lookup = useCallback(async (code) => {
    const value = (code || "").trim();
    if (!value) return;

    const id = ++requestRef.current;
    setLoading(true);
    setError("");
    setResult(null);

    try {
      const data = await getJson(`/api/Product/GetPurchasePrice/${encodeURIComponent(value)}`);
      if (id === requestRef.current) setResult(data);
    } catch (e) {
      if (id === requestRef.current) setError(e.message || "Something went wrong. Please try again.");
    } finally {
      if (id === requestRef.current) {
        setLoading(false);
        setBarcode("");
        inputRef.current?.focus(); // ready for the next scan
      }
    }
  }, []);

  const submit = (e) => {
    e.preventDefault();
    lookup(barcode);
  };

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Camera: starts once the <video> is on screen, stops when closed / after a scan / when the section is left.
  useEffect(() => {
    if (!cameraOn) return undefined;

    let cancelled = false;
    let controls = null;

    (async () => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw Object.assign(new Error("insecure"), { name: "InsecureContext" });
        }

        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (cancelled) return;

        const reader = new BrowserMultiFormatReader();
        const started = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" } } },
          videoRef.current,
          (res, _err, ctrl) => {
            if (res && !cancelled) {
              cancelled = true;
              ctrl.stop();
              setCameraOn(false);
              lookup(res.getText());
            }
          }
        );

        if (cancelled) started.stop();
        else controls = started;
      } catch (e) {
        if (cancelled) return;
        setCameraOn(false);
        if (e.name === "NotAllowedError" || e.name === "SecurityError")
          setCameraMsg("Camera permission was blocked. Allow the camera for this site in the browser, then try again.");
        else if (e.name === "NotFoundError" || e.name === "OverconstrainedError")
          setCameraMsg("No camera was found on this device.");
        else if (e.name === "NotReadableError")
          setCameraMsg("The camera is in use by another app. Close it and try again.");
        else if (e.name === "InsecureContext")
          setCameraMsg("The camera only works on an https address (or localhost).");
        else setCameraMsg("Could not start the camera. Use a barcode scanner or type the code.");
      }
    })();

    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [cameraOn, lookup]);

  const prices = result?.purchasePrices ?? [];
  const fromBatch = result?.source === "PurchaseBatch";

  return (
    <section className="sp-card" aria-labelledby="pp-title">
      <h2 id="pp-title" className="sp-card-title">Purchase price</h2>
      <p className="pp-help">Scan a barcode, or type it and press Enter.</p>

      <form className="pp-row" onSubmit={submit}>
        <label htmlFor="pp-barcode" className="pp-sr">Barcode</label>
        <input
          id="pp-barcode"
          ref={inputRef}
          className="pp-input"
          value={barcode}
          onChange={(e) => setBarcode(e.target.value)}
          placeholder="Scan barcode here…"
          autoComplete="off"
        />
        <button type="submit" className="pp-btn pp-btn-primary" disabled={loading || !barcode.trim()}>
          {loading ? "Looking up…" : "Get price"}
        </button>
        <button
          type="button"
          className="pp-btn"
          onClick={() => {
            setCameraMsg("");
            setCameraOn((on) => !on);
          }}
        >
          {cameraOn ? "Stop camera" : "Camera"}
        </button>
      </form>

      {cameraMsg ? <p className="pp-error" role="alert">{cameraMsg}</p> : null}
      {cameraOn && <video ref={videoRef} className="pp-video" playsInline muted autoPlay />}
      {error ? <p className="pp-error" role="alert">{error}</p> : null}

      {result && (
        <div className="pp-result" aria-live="polite">
          <div className="pp-name">{result.productName}</div>
          <div className="pp-muted">
            Barcode {result.barcode}
            {result.productCode ? ` · Code ${result.productCode}` : ""}
          </div>

          <div className="pp-price">{money(result.purchasePrice)}</div>
          <span className="pp-source">{fromBatch ? "From purchase batch" : "From product (no purchase batch)"}</span>

          {prices.length > 1 && <p className="pp-help">{prices.length} purchase prices found:</p>}

          <div className="pp-table-wrap">
            <table className="pp-table">
              <thead>
                <tr>
                  <th scope="col" className="pp-num">Price</th>
                  <th scope="col" className="pp-num">Qty</th>
                  <th scope="col">Invoice</th>
                  <th scope="col">Supplier</th>
                </tr>
              </thead>
              <tbody>
                {prices.map((p, i) => (
                  <tr key={i}>
                    <td className="pp-num">{money(p.purchasePrice)}</td>
                    <td className="pp-num">{qtyText(p.quantity)}</td>
                    <td>{p.invoiceNumber || "–"}</td>
                    <td>{p.supplierName || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

/* ───────────────────── 2. browse by category / sub-category ───────────────────── */

function BrowseBySubCategory() {
  const [categories, setCategories] = useState([]);
  const [subs, setSubs] = useState([]);
  const [categoryId, setCategoryId] = useState("");
  const [subId, setSubId] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);

  const [data, setData] = useState(null); // response of GetPurchasePriceBySubCategory
  const [loadingCats, setLoadingCats] = useState(true);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [loadingRows, setLoadingRows] = useState(false);
  const [error, setError] = useState("");

  const fail = (e) => {
    if (e.name !== "AbortError") setError(e.message || "Something went wrong. Please try again.");
  };

  // categories (first dropdown)
  useEffect(() => {
    const ctrl = new AbortController();
    setError("");
    getJson("/api/Product/GetCategoryOptions", ctrl.signal)
      .then((d) => setCategories(d.categories || []))
      .catch(fail)
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingCats(false);
      });
    return () => ctrl.abort();
  }, []);

  // sub-categories of the chosen category (second dropdown)
  useEffect(() => {
    if (!categoryId) {
      setSubs([]);
      return undefined;
    }
    const ctrl = new AbortController();
    setError("");
    setLoadingSubs(true);
    getJson(`/api/Product/GetSubCategoryOptions?categoryId=${categoryId}`, ctrl.signal)
      .then((d) => setSubs(d.subCategories || []))
      .catch(fail)
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingSubs(false);
      });
    return () => ctrl.abort();
  }, [categoryId]);

  // products of the chosen sub-category
  useEffect(() => {
    if (!subId) {
      setData(null);
      return undefined;
    }
    const ctrl = new AbortController();
    setError("");
    setLoadingRows(true);
    getJson(`/api/Product/GetPurchasePriceBySubCategory/${subId}?inStockOnly=${inStockOnly}`, ctrl.signal)
      .then(setData)
      .catch(fail)
      .finally(() => {
        if (!ctrl.signal.aborted) setLoadingRows(false);
      });
    return () => ctrl.abort();
  }, [subId, inStockOnly]);

  const pickCategory = (e) => {
    setCategoryId(e.target.value);
    setSubId(""); // the old sub-category does not belong to the new category
    setData(null);
  };

  const products = data?.products ?? [];

  return (
    <section className="sp-card" aria-labelledby="pp-browse-title">
      <h2 id="pp-browse-title" className="sp-card-title">Purchase price by category</h2>
      <p className="pp-help">Pick a category, then a sub-category, to see its products.</p>

      <div className="pp-fields">
        <div className="pp-field">
          <label htmlFor="pp-category">Category</label>
          <select
            id="pp-category"
            className="pp-input"
            value={categoryId}
            onChange={pickCategory}
            disabled={loadingCats}
          >
            <option value="">{loadingCats ? "Loading…" : "Select a category"}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        <div className="pp-field">
          <label htmlFor="pp-subcategory">Sub-category</label>
          <select
            id="pp-subcategory"
            className="pp-input"
            value={subId}
            onChange={(e) => setSubId(e.target.value)}
            disabled={!categoryId || loadingSubs}
          >
            <option value="">
              {!categoryId
                ? "Select a category first"
                : loadingSubs
                  ? "Loading…"
                  : subs.length
                    ? "Select a sub-category"
                    : "No sub-categories"}
            </option>
            {subs.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
      </div>

      <label className="pp-check">
        <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} />
        Only products in stock
      </label>

      {error ? <p className="pp-error" role="alert">{error}</p> : null}
      {loadingRows && <p className="pp-help" aria-busy="true">Loading products…</p>}

      {data && !loadingRows && (
        <div className="pp-result" aria-live="polite">
          <div className="pp-name">
            {data.subCategoryName} <span className="pp-muted">· {data.count} {data.count === 1 ? "product" : "products"}</span>
          </div>

          {products.length === 0 ? (
            <p className="pp-help">No products to show.</p>
          ) : (
            <div className="pp-table-wrap">
              <table className="pp-table">
                <thead>
                  <tr>
                    <th scope="col">Barcode</th>
                    <th scope="col">Product</th>
                    <th scope="col">Size</th>
                    <th scope="col" className="pp-num">Available</th>
                    <th scope="col" className="pp-num">Purchase price</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td>{p.barcode}</td>
                      <td>{p.productName}</td>
                      <td>{p.size || "–"}</td>
                      <td className="pp-num">{qtyText(p.quantity)}</td>
                      <td className="pp-num">
                        {(p.purchasePrices?.length ? p.purchasePrices : [{ purchasePrice: p.purchasePrice }])
                          .map((x) => money(x.purchasePrice))
                          .join(" / ")}
                        {p.source === "Product" ? <div className="pp-muted">product price</div> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/* ───────────────────────── the section ───────────────────────── */

export default function PurchasePriceScanner() {
  return (
    <>
      <BarcodeLookup />
      <BrowseBySubCategory />
    </>
  );
}
