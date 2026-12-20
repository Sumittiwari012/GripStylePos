import { useCallback, useEffect, useRef, useState } from "react";
import { getJson } from "../Store/storeApi";
import "./purchasePriceScanner.css";

// "Purchase price" section of the store panel (used by StorePanel.jsx; /purchase-price in App.jsx is optional).
// Lives in Components/GetPurchasePrice/.
//
// Uses one endpoint of ProductController:
//   GET api/Product/GetPurchasePrice/{barcode}
// A hardware scanner types the barcode and presses Enter, which submits the form. The Camera button scans
// with the browser's BarcodeDetector (Chrome / Edge / Android; hidden message elsewhere).
// The price comes from the product's purchase batches; when there are none it falls back to the product's own
// purchase price. "source" in the response says which one was used, and every batch price is listed.

const money = (n) => Number(n).toLocaleString("en-IN", { style: "currency", currency: "INR" });
const qtyText = (n) => (n == null ? "–" : Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 }));

export default function PurchasePriceScanner() {
  const [barcode, setBarcode] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [cameraOn, setCameraOn] = useState(false);
  const [cameraMsg, setCameraMsg] = useState("");

  const inputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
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

  // ── camera ──
  const stopCamera = useCallback(() => {
    clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
  }, []);

  const startCamera = async () => {
    setCameraMsg("");
    if (!("BarcodeDetector" in window)) {
      setCameraMsg("Camera scanning is not supported in this browser. Use a barcode scanner or type the code.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setCameraOn(true);

      // wait for the <video> to mount
      requestAnimationFrame(async () => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});

        const detector = new window.BarcodeDetector({
          formats: ["ean_13", "ean_8", "code_128", "code_39", "upc_a", "upc_e", "qr_code"],
        });

        timerRef.current = setInterval(async () => {
          try {
            const codes = await detector.detect(video);
            if (codes.length > 0) {
              stopCamera();
              lookup(codes[0].rawValue);
            }
          } catch {
            /* ignore a bad frame */
          }
        }, 300);
      });
    } catch {
      setCameraMsg("Could not open the camera. Check the browser permission (it needs https).");
      stopCamera();
    }
  };

  useEffect(() => {
    inputRef.current?.focus();
    return stopCamera; // stop the camera when the section is closed
  }, [stopCamera]);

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
        <button type="button" className="pp-btn" onClick={cameraOn ? stopCamera : startCamera}>
          {cameraOn ? "Stop camera" : "Camera"}
        </button>
      </form>

      {cameraMsg ? <p className="pp-error" role="alert">{cameraMsg}</p> : null}
      {cameraOn && <video ref={videoRef} className="pp-video" playsInline muted />}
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

          {prices.length > 1 && (
            <p className="pp-help">{prices.length} purchase prices found:</p>
          )}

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
