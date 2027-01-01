import { lazy, Suspense, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { storeSession } from "./StoreLogin";
import GodownSection from "./GodownSection";
import DispatchSection from "./DispatchSection";
import RackSection from "./RackSection";
import CashSection from "./CashSection";
import PurchasePriceScanner from "../GetPurchasePrice/PurchasePriceScanner";
import "./storePanel.css";

// Reached only through this panel: these pages have no routes of their own in App.jsx.
const Offers = lazy(() => import("../Offers/Offers"));
const Accounts = lazy(() => import("../accounts"));
const CategorySalesDashboard = lazy(() => import("../CategorySalesDashBoard/CategorySalesDashBoard"));
const ProductStockReport = lazy(() => import("../ProductStockReport"));

// Page shown after a successful store login (route: /store).
// Wrap it in <RequireStoreUser> in App.jsx so only logged-in users can open it.
//
// The welcome title and "Your login" card are unchanged. Below them are the sections:
//   1. Check godown        stock in the godown linked to this store (see GodownSection.jsx)
//   2. Dispatch            goods leaving / entering the godown, and creating a new dispatch (see DispatchSection.jsx)
//   3. Assign rack         put received goods on racks in the store (see RackSection.jsx)
//   4. Purchase price      scan a barcode and see its purchase price(s) (see ../GetPurchasePrice/PurchasePriceScanner.jsx)
//   Cash: counter balance, cash out and payments (see CashSection.jsx)
//   5-8. Offers, Accounts, Sales, Stock report   existing pages, opened only from here

const SECTIONS = [
  { key: "godown", label: "Check godown", desc: "Stock in your godown" },
  { key: "dispatch", label: "Dispatch", desc: "Send and receive goods" },
  { key: "rack", label: "Assign rack", desc: "Put goods on racks" },
  { key: "cash", label: "Cash", desc: "Counter balance and cash out" },
  { key: "price", label: "Purchase price", desc: "Scan a barcode for its cost" },
  { key: "offers", label: "Offers", desc: "Create and manage offers" },
  { key: "accounts", label: "Accounts", desc: "Payments and accounts" },
  { key: "sales", label: "Sales", desc: "Sales dashboard" },
  { key: "stock", label: "Stock report", desc: "Product stock report" },
];

// Full-page tools need more room than the 720px store sections.
const WIDE_TABS = new Set(["offers", "accounts", "sales", "stock"]);

// Accounts team: users whose user type (MUserType.UserTypeName) contains "account" (e.g. "Accounts", "Accountant").
// They log in through the normal store login but only get the Accounts section.
const isAccountsUser = (s) => /account/i.test(s?.userTypeName || "");
const ACCOUNTS_ONLY = SECTIONS.filter((x) => x.key === "accounts");

const fmtDateTime = (d) =>
  d
    ? new Date(d).toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "–";

export default function StorePanel() {
  const nav = useNavigate();
  const s = storeSession.get();
  const accountsOnly = isAccountsUser(s);
  const sections = accountsOnly ? ACCOUNTS_ONLY : SECTIONS;
  const [tab, setTab] = useState(accountsOnly ? "accounts" : "godown");

  const logout = () => {
    storeSession.clear();
    nav("/store-login", { replace: true });
  };

  // Guard for direct use without RequireStoreUser
  if (!s?.userId) return <Navigate to="/store-login" replace />;

  // never show a section this user type may not open
  const activeTab = sections.some((x) => x.key === tab) ? tab : sections[0].key;

  return (
    <div className="sp-page">
      <header className="sp-header">
        <div className="sp-header-main">
          <span className="sp-store">{s.storeName || `Store ${s.storeId}`}</span>
          <span className="sp-user">
            {s.userName}
            {s.userTypeName ? ` (${s.userTypeName})` : ""}
          </span>
        </div>
        <button type="button" className="sp-logout" onClick={logout}>
          Log out
        </button>
      </header>

      <main className={`sp-main${WIDE_TABS.has(activeTab) ? " sp-main-wide" : ""}`}>
        {/* ---- Original part of the panel (unchanged) ---- */}
        <h1 className="sp-title">Welcome, {s.userName}</h1>

        <section className="sp-card" aria-labelledby="sp-account">
          <h2 id="sp-account" className="sp-card-title">Your login</h2>
          <dl className="sp-details">
            <div>
              <dt>Store</dt>
              <dd>{s.storeName || s.storeId}</dd>
            </div>
            <div>
              <dt>Name</dt>
              <dd>{s.userName}</dd>
            </div>
            <div>
              <dt>Mobile number</dt>
              <dd>{s.mobileNumber}</dd>
            </div>
            <div>
              <dt>User type</dt>
              <dd>{s.userTypeName || s.userTypeId}</dd>
            </div>
            <div>
              <dt>Logged in</dt>
              <dd>{fmtDateTime(s.loggedInAt)}</dd>
            </div>
          </dl>
        </section>

        {/* ---- Store sections: one box per option, wraps onto new rows (no sideways scrolling) ---- */}
        {sections.length > 1 && (
        <nav className="sp-tiles" role="tablist" aria-label="Store sections">
          {sections.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              id={`sp-tab-${x.key}`}
              aria-selected={activeTab === x.key}
              aria-controls={`sp-panel-${x.key}`}
              className={`sp-tile${activeTab === x.key ? " on" : ""}`}
              onClick={() => setTab(x.key)}
            >
              <span className="sp-tile-title">{x.label}</span>
              <span className="sp-tile-desc">{x.desc}</span>
            </button>
          ))}
        </nav>
        )}

        <div role="tabpanel" id={`sp-panel-${activeTab}`} aria-labelledby={`sp-tab-${activeTab}`}>
          {activeTab === "godown" && <GodownSection session={s} />}
          {activeTab === "dispatch" && <DispatchSection session={s} />}
          {activeTab === "rack" && <RackSection session={s} />}
          {activeTab === "cash" && <CashSection />}
          {activeTab === "price" && <PurchasePriceScanner />}
          <Suspense fallback={<p className="sp-foot" aria-busy="true">Loading…</p>}>
            {activeTab === "offers" && <Offers />}
            {activeTab === "accounts" && <Accounts />}
            {activeTab === "sales" && <CategorySalesDashboard />}
            {activeTab === "stock" && <ProductStockReport />}
          </Suspense>
        </div>
      </main>
    </div>
  );
}