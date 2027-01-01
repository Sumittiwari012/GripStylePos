import { useCallback, useEffect, useState } from "react";
import { getJson, postJson } from "./storeApi";
import "./cashSection.css";

// "Cash" section of the store panel. Uses CashController (api/Cash).
// Available balance (all dates) = cash collected - cash taken out.
const money = (n) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (d) => new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const isCash = (p) => p.paymentMethod?.trim().toUpperCase() === "CASH";
const sum = (list, key) => list.reduce((n, x) => n + Number(x[key]), 0);

export default function CashSection() {
  const [counters, setCounters] = useState([]);
  const [balances, setBalances] = useState(null);
  const [balanceError, setBalanceError] = useState("");

  // cash out form
  const [outCounter, setOutCounter] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");

  // history search
  const [counterId, setCounterId] = useState("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [cashOnly, setCashOnly] = useState(true);
  const [result, setResult] = useState(null); // { payments, cashOuts }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadBalances = useCallback(async () => {
    setBalanceError("");
    try {
      const ids = await getJson("/api/Cash/Counters");
      setCounters(ids);
      setBalances(await Promise.all(ids.map((id) => getJson(`/api/Cash/Balance?counterId=${id}`))));
    } catch {
      setBalances(null); // never leave an out-of-date balance on screen
      setBalanceError("Could not load the counter balances.");
    }
  }, []);

  useEffect(() => {
    loadBalances();
  }, [loadBalances]);

  const fetchHistory = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const query = `from=${from}&to=${to}${counterId ? `&counterId=${counterId}` : ""}`;
      const [payments, cashOuts] = await Promise.all([
        getJson(`/api/Cash/Payments?${query}`),
        getJson(`/api/Cash/CashOuts?${query}`),
      ]);
      setResult({ payments, cashOuts });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const search = (e) => {
    e.preventDefault();
    fetchHistory();
  };

  const saveCashOut = async (e) => {
    e.preventDefault();
    setSaveError("");
    setNotice("");
    if (!reason.trim()) return setSaveError("Enter a reason.");

    setSaving(true);
    try {
      await postJson("/api/Cash/CashOut", {
        counterId: Number(outCounter),
        amount: Number(amount),
        reason: reason.trim(),
      });
      setNotice(`${money(amount)} taken out of counter ${outCounter}.`);
      setAmount("");
      setReason("");
      await loadBalances();
      if (result) await fetchHistory();
    } catch (err) {
      // TypeError = the connection failed, so the entry may or may not have been saved
      setSaveError(err instanceof TypeError
        ? "Connection lost. Check the cash out list before trying again."
        : err.message);
    } finally {
      setSaving(false);
    }
  };

  // old results are cleared whenever the search changes, so they are never read as the new one
  const change = (set) => (e) => {
    set(e.target.value);
    setResult(null);
  };

  const options = counters.map((c) => <option key={c} value={c}>Counter {c}</option>);
  const available = balances?.find((b) => String(b.counterId) === outCounter)?.availableBalance;
  const shown = (result?.payments ?? []).filter((p) => !cashOnly || isCash(p));
  const cashOuts = result?.cashOuts ?? [];

  return (
    <section className="sp-card" aria-labelledby="cs-title">
      <h2 id="cs-title" className="sp-card-title">Cash</h2>

      {balanceError && (
        <p className="cs-error" role="alert">
          {balanceError} <button type="button" onClick={loadBalances}>Try again</button>
        </p>
      )}
      {balances && (
        <div className="cs-balances">
          {balances.map((b) => (
            <div key={b.counterId} className="cs-balance">
              Counter {b.counterId}
              <strong>{money(b.availableBalance)}</strong>
              <span>{money(b.cashCollected)} collected</span>
              <span>{money(b.cashTakenOut)} taken out</span>
            </div>
          ))}
        </div>
      )}

      <h3 className="cs-heading">Take cash out</h3>
      <form className="cs-filters" onSubmit={saveCashOut}>
        <label>Counter
          <select value={outCounter} required onChange={(e) => setOutCounter(e.target.value)}>
            <option value="">Select</option>
            {options}
          </select>
        </label>
        <label>Amount (₹)
          <input type="number" inputMode="decimal" min="0.01" step="0.01" max={available > 0 ? available : undefined}
            value={amount} required onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="cs-reason">Reason
          <input type="text" maxLength={250} value={reason} required onChange={(e) => setReason(e.target.value)} />
        </label>
        <button type="submit" disabled={saving}>{saving ? "Saving…" : "Take out"}</button>
      </form>
      {saveError && <p className="cs-error" role="alert">{saveError}</p>}
      {notice && <p className="cs-ok" role="status">{notice}</p>}

      <h3 className="cs-heading">History</h3>
      <form className="cs-filters" onSubmit={search}>
        <label>Counter
          <select value={counterId} onChange={change(setCounterId)}>
            <option value="">All counters</option>
            {options}
          </select>
        </label>
        <label>From
          <input type="date" value={from} max={to} required onChange={change(setFrom)} />
        </label>
        <label>To
          <input type="date" value={to} min={from} required onChange={change(setTo)} />
        </label>
        <button type="submit" disabled={busy}>{busy ? "Loading…" : "Show"}</button>
      </form>

      <label className="cs-check">
        <input type="checkbox" checked={cashOnly} onChange={(e) => setCashOnly(e.target.checked)} /> Cash payments only
      </label>

      {error && <p className="cs-error" role="alert">{error}</p>}

      {result && (
        <>
          <h3 className="cs-heading">Cash taken out: {money(sum(cashOuts, "amount"))}</h3>
          {cashOuts.length === 0 ? (
            <p>No cash was taken out on these dates.</p>
          ) : (
            <div className="cs-scroll">
              <table className="cs-table">
                <thead>
                  <tr><th>Date</th><th>Counter</th><th>Reason</th><th className="cs-num">Amount</th></tr>
                </thead>
                <tbody>
                  {cashOuts.map((c) => (
                    <tr key={c.id}>
                      <td>{when(c.createdDate)}</td>
                      <td>{c.counterId}</td>
                      <td>{c.reason}</td>
                      <td className="cs-num">{money(c.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="cs-heading">{cashOnly ? "Cash payments" : "All payments"}: {money(sum(shown, "amountPaid"))}</h3>
          {shown.length === 0 ? (
            <p>No payments found for these dates.</p>
          ) : (
            <div className="cs-scroll">
              <table className="cs-table">
                <thead>
                  <tr><th>Date</th><th>Invoice</th><th>Customer</th><th>Counter</th>{!cashOnly && <th>Method</th>}<th className="cs-num">Amount</th></tr>
                </thead>
                <tbody>
                  {shown.map((p) => (
                    <tr key={p.id}>
                      <td>{when(p.createdDate)}</td>
                      <td>{p.invoiceNumber}</td>
                      <td>{p.customerName || "–"}</td>
                      <td>{p.counterId}</td>
                      {!cashOnly && <td>{p.paymentMethod}</td>}
                      <td className="cs-num">{money(p.amountPaid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
