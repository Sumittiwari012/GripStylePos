import { useCallback, useEffect, useState } from "react";
import { getJson, postJson } from "./storeApi";
import "./cashSection.css";

// "Cash" section of the store panel. Uses CashController (api/Cash).
// Available balance (all dates) = cash collected - cash taken out.
const money = (n) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (d) => new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const today = () => daysAgo(0);
const dayOf = (x) => x.createdDate.slice(0, 10); // the same calendar date the server filters on
const dayName = (d) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
// Reasons offered when taking cash out. "Other" opens a box to type one.
const REASONS = [
  "Office expense",
  "Tea and snacks",
  "Transport",
  "Salary advance",
  "Supplier payment",
  "Bank deposit",
  "Repair and maintenance",
  "Electricity and other bills",
  "Owner withdrawal",
  "Other",
];
const isCash = (p) => p.paymentMethod?.trim().toUpperCase() === "CASH";
const sum = (list, key) => list.reduce((n, x) => n + Number(x[key]), 0);

export default function CashSection() {
  const [counters, setCounters] = useState([]);
  const [balances, setBalances] = useState(null);
  const [balanceError, setBalanceError] = useState("");

  // date filter for the counter cards, today by default
  const [cardFrom, setCardFrom] = useState(today);
  const [cardTo, setCardTo] = useState(today);
  const [allDates, setAllDates] = useState(false);
  const [period, setPeriod] = useState(null); // { from, to, payments, cashOuts }
  const [version, setVersion] = useState(0); // bumped to reload the dates after a cash out
  const [periodError, setPeriodError] = useState("");

  // cash out form
  const [outCounter, setOutCounter] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [otherReason, setOtherReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");

  // history search
  const [counterId, setCounterId] = useState("");
  const [from, setFrom] = useState(() => daysAgo(6)); // last 7 days
  const [to, setTo] = useState(today);
  const [cashOnly, setCashOnly] = useState(true);
  const [result, setResult] = useState(null); // { payments, cashOuts }
  const [day, setDay] = useState(""); // "" = list every day in the range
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

  useEffect(() => {
    setPeriod(null); // never show the old dates' figures as the new ones
    setPeriodError("");
    if (allDates || !cardFrom || !cardTo || cardFrom > cardTo) return;
    const ctrl = new AbortController(); // drops the answer for dates that were changed meanwhile
    Promise.all([
      getJson(`/api/Cash/Payments?from=${cardFrom}&to=${cardTo}`, ctrl.signal),
      getJson(`/api/Cash/CashOuts?from=${cardFrom}&to=${cardTo}`, ctrl.signal),
    ])
      .then(([payments, cashOuts]) => setPeriod({ from: cardFrom, to: cardTo, payments, cashOuts }))
      .catch((err) => err.name !== "AbortError" && setPeriodError(err.message));
    return () => ctrl.abort();
  }, [cardFrom, cardTo, allDates, version]);

  const pickDate = (set) => (e) => {
    set(e.target.value);
    setAllDates(false);
  };

  const showToday = () => {
    setCardFrom(today());
    setCardTo(today());
    setAllDates(false);
  };

  const fetchHistory = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    setDay("");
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
    const finalReason = reason === "Other" ? otherReason.trim() : reason;
    if (!finalReason) return setSaveError("Enter a reason.");

    setSaving(true);
    try {
      await postJson("/api/Cash/CashOut", {
        counterId: Number(outCounter),
        amount: Number(amount),
        reason: finalReason,
      });
      setNotice(`${money(amount)} taken out of counter ${outCounter}.`);
      setAmount("");
      setReason("");
      setOtherReason("");
      await loadBalances();
      setVersion((v) => v + 1);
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
  const allPayments = result?.payments ?? [];
  const allCashOuts = result?.cashOuts ?? [];

  // one row per date that has a cash sale or a cash out, newest first
  const days = [...new Set([...allPayments.filter(isCash), ...allCashOuts].map(dayOf))]
    .sort()
    .reverse()
    .map((date) => {
      const collected = sum(allPayments.filter((p) => isCash(p) && dayOf(p) === date), "amountPaid");
      const takenOut = sum(allCashOuts.filter((c) => dayOf(c) === date), "amount");
      return { date, collected, takenOut };
    });

  const inDay = (x) => !day || dayOf(x) === day;
  const shown = allPayments.filter((p) => (!cashOnly || isCash(p)) && inDay(p));
  const cashOuts = allCashOuts.filter(inDay);

  return (
    <section className="sp-card" aria-labelledby="cs-title">
      <h2 id="cs-title" className="sp-card-title">Cash</h2>

      {balanceError && (
        <p className="cs-error" role="alert">
          {balanceError} <button type="button" onClick={loadBalances}>Try again</button>
        </p>
      )}
      <div className="cs-filters">
        <label>From
          <input type="date" value={cardFrom} max={cardTo} onChange={pickDate(setCardFrom)} />
        </label>
        <label>To
          <input type="date" value={cardTo} min={cardFrom} onChange={pickDate(setCardTo)} />
        </label>
        {allDates
          ? <button type="button" onClick={showToday}>Today</button>
          : <button type="button" onClick={() => setAllDates(true)}>All dates</button>}
      </div>
      {!allDates && (!cardFrom || !cardTo || cardFrom > cardTo) && (
        <p className="cs-error" role="alert">Choose a From date that is not after the To date.</p>
      )}
      {!allDates && !period && !periodError && cardFrom && cardTo && cardFrom <= cardTo && <p className="cs-sub">Loading…</p>}
      {periodError && <p className="cs-error" role="alert">{periodError}</p>}

      {balances && (allDates || period) && (
        <>
          <p className="cs-sub">
            {allDates
              ? "Showing all dates"
              : period.from === period.to
                ? `Showing ${dayName(period.from)}`
                : `Showing ${dayName(period.from)} to ${dayName(period.to)}`}
          </p>
          <div className="cs-balances">
            {balances.map((b) => {
              const collected = !allDates
                ? sum(period.payments.filter((p) => p.counterId === b.counterId && isCash(p)), "amountPaid")
                : b.cashCollected;
              const takenOut = !allDates
                ? sum(period.cashOuts.filter((c) => c.counterId === b.counterId), "amount")
                : b.cashTakenOut;
              return (
                <div key={b.counterId} className="cs-balance">
                  Counter {b.counterId}
                  <strong>{money(collected - takenOut)}</strong>
                  <span>{money(collected)} collected</span>
                  <span>{money(takenOut)} taken out</span>
                  {!allDates && <span>{money(b.availableBalance)} available now</span>}
                </div>
              );
            })}
          </div>
        </>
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
          <select value={reason} required onChange={(e) => setReason(e.target.value)}>
            <option value="">Select</option>
            {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        {reason === "Other" && (
          <label className="cs-reason">Type the reason
            <input type="text" maxLength={250} value={otherReason} required autoFocus onChange={(e) => setOtherReason(e.target.value)} />
          </label>
        )}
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
          <h3 className="cs-heading">Day-wise cash</h3>
          {days.length === 0 ? (
            <p>No cash was collected or taken out on these dates.</p>
          ) : (
            <div className="cs-scroll">
              <table className="cs-table">
                <thead>
                  <tr><th>Date</th><th className="cs-num">Collected</th><th className="cs-num">Taken out</th><th className="cs-num">Difference</th></tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d.date} className={day === d.date ? "cs-picked" : undefined}>
                      <td>
                        <button type="button" className="cs-day" aria-pressed={day === d.date} onClick={() => setDay(day === d.date ? "" : d.date)}>
                          {dayName(d.date)}
                        </button>
                      </td>
                      <td className="cs-num">{money(d.collected)}</td>
                      <td className="cs-num">{money(d.takenOut)}</td>
                      <td className="cs-num">{money(d.collected - d.takenOut)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th>Total</th>
                    <th className="cs-num">{money(sum(days, "collected"))}</th>
                    <th className="cs-num">{money(sum(days, "takenOut"))}</th>
                    <th className="cs-num">{money(sum(days, "collected") - sum(days, "takenOut"))}</th>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {day && (
            <p>Showing entries for {dayName(day)} only. <button type="button" className="cs-day" onClick={() => setDay("")}>Show all days</button></p>
          )}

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
