import React, { useState, useEffect } from 'react';
import './pdtsection.css';
import DeviceSettings from './DeviceSettings';
import BillingSection from './billingSection';
import PurchaseMasterList from './Purchasemasterlist';
import PurchaseDetailList from './Purchasedetaillist';
import PaymentList from './Paymentlist';
import ReturnSection from './returnsection';
import Report from './report';
import LoginPage from './LoginPage';
import PettyCashCheck from './PettyCashCheck';
import Admin from './Admin';
import './glassTheme.css';
import './sectionTheme.css';
import ColorWheel from './ColorWheel';
const API_BASE_URL = 'https://gripstyleapi.runasp.net';

// Simple emoji placeholders for nav icons — swap these for real SVGs
// or an icon font/library whenever you have one wired up.
const NAV_ICONS = {
  products: '🛒',
  invoices: '🧾',
  invoiceDetail: '📑',
  payment: '💳',
  returns: '🔄',
  report: '📊',
  admin: '🛠️',
  settings: '⚙️',
  freeze: '❄️',
  logout: '🚪'
};

const COLUMN_OPTIONS = [2, 3, 4, 5, 6];

// ─────────────────────────────────────────────────────────
// Product Listing — its own component, its own div.
// Collapsed by default so the full catalog isn't sitting on
// screen all the time; opens on demand via the toggle button.
// ─────────────────────────────────────────────────────────
function ProductListing({ products, loading, fetchError, onAddToCart, display }) {
  const [searchTerm, setSearchTerm] = useState('');

  const [pinnedIds, setPinnedIds] = useState(() => {
    try { return JSON.parse(localStorage.getItem('pinnedProducts')) || []; } catch { return []; }
  });
  const togglePin = (id) => {
    const next = pinnedIds.includes(id) ? pinnedIds.filter((x) => x !== id) : [...pinnedIds, id];
    setPinnedIds(next);
    localStorage.setItem('pinnedProducts', JSON.stringify(next));
  };
  const pinned = pinnedIds.map((id) => products.find((p) => p.id === id)).filter(Boolean);
  const gridStyle = { gridTemplateColumns: `repeat(${display.columns}, minmax(0, 1fr))` };

  const renderCard = (product) => {
    const salePrice = Number(product.retailSalePrice) || 0;
    const mrp = Number(product.mrp) || 0;
    const isPinned = pinnedIds.includes(product.id);
    return (
      <div key={product.id} className={`pdt-card${isPinned ? ' pdt-card--pinned' : ''}`}>
        <button type="button" className="pdt-card-add" onClick={() => onAddToCart(product)}>
          <span className="pdt-card-title">{product.productName}</span>
          {display.barcode && <span className="pdt-card-row">Barcode: {product.barcode}</span>}
          <span className="pdt-card-price-row">
            <span className="pdt-card-price">₹{salePrice.toFixed(2)}</span>
            {display.mrp && mrp > 0 && (
              <span className="pdt-card-row">
                MRP: <span className={mrp > salePrice ? 'pdt-card-mrp-strike' : ''}>₹{mrp.toFixed(2)}</span>
              </span>
            )}
          </span>
          {display.stock && <span className="pdt-card-row">Quantity: <strong>{product.quantity}</strong></span>}
        </button>
        <button
          type="button"
          className="pdt-pin"
          aria-pressed={isPinned}
          onClick={() => togglePin(product.id)}
          title={isPinned ? 'Unpin product' : 'Pin to the top'}
        >
          {isPinned ? '📌 Pinned' : '📌 Pin'}
        </button>
      </div>
    );
  };

  // Only pinned products are listed. Searching by name or barcode finds the others,
  // so they can be added to the bill or pinned.
  const term = searchTerm.trim().toLowerCase();
  const shown = term
    ? products.filter((p) => `${p.productName ?? ''} ${p.barcode ?? ''}`.toLowerCase().includes(term))
    : pinned;

  return (
    <div className="pdt-product-listing">
      <div className="pdt-listing-header">
        <h2 className="pdt-heading">{term ? 'Search results' : 'Pinned products'}</h2>
      </div>

      <div className="pdt-listing-body">
        <input
          type="text"
          placeholder="Search by name or barcode to find or pin a product"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="pdt-search-input"
        />
        {loading && <p className="pdt-status-text">Loading products...</p>}
        {fetchError && <p className="pdt-error-text">{fetchError}</p>}
        {!loading && !fetchError && (
          shown.length > 0
            ? <div className="pdt-grid" style={gridStyle}>{shown.map(renderCard)}</div>
            : <p className="pdt-status-text">
                {term ? 'No products match your search.' : 'No pinned products yet. Search for a product and press Pin.'}
              </p>
        )}
      </div>
    </div>
  );
}

function Pdtsection() {
  const [activeView, setActiveView] = useState('products'); // 'products' | 'invoices'

  // Display settings for the product cards, remembered on this computer
  const [display, setDisplay] = useState(() => {
    const defaults = { columns: 4, barcode: true, mrp: true, stock: true };
    const compact = window.innerWidth >= 1600 ? 5 : 4;
    try {
      const saved = JSON.parse(localStorage.getItem('productDisplayCompact'));
      if (saved) return { ...defaults, ...saved };
      return { ...defaults, ...JSON.parse(localStorage.getItem('productDisplay')), columns: compact };
    } catch { return { ...defaults, columns: compact }; }
  });
  const changeDisplay = (key, value) => {
    const next = { ...display, [key]: value };
    setDisplay(next);
    localStorage.setItem('productDisplayCompact', JSON.stringify(next));
  };
  const [isFrozen, setIsFrozen] = useState(() => {
    return localStorage.getItem('isFrozen') === 'true';
  });
  const [cart, setCart] = useState([]);

  const [navOpen, setNavOpen] = useState(false);
  const [theme, setTheme] = useState(() => localStorage.getItem('posTheme') || 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('posTheme', theme);
  }, [theme]);

  // Theme colour chosen in Settings. Empty = the original colours.
  const [accent, setAccent] = useState(() => localStorage.getItem('posAccent') || '');
  useEffect(() => {
    const root = document.documentElement;
    if (!accent) {
      delete root.dataset.accent;
      ['--acc', '--acc2', '--acc-btn'].forEach((name) => root.style.removeProperty(name));
      localStorage.removeItem('posAccent');
      return;
    }
    // Darken light colours for buttons until white text is readable on them
    let rgb = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
    const luminance = (c) => c
      .map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
      .reduce((total, v, i) => total + v * [0.2126, 0.7152, 0.0722][i], 0);
    while (1.05 / (luminance(rgb) + 0.05) < 4.5) rgb = rgb.map((v) => Math.floor(v * 0.92));
    root.dataset.accent = 'custom';
    root.style.setProperty('--acc', accent);
    root.style.setProperty('--acc2', `rgb(${rgb.join(',')})`);
    root.style.setProperty('--acc-btn', `rgb(${rgb.join(',')})`);
    localStorage.setItem('posAccent', accent);
  }, [accent]);

  // Billing panel transparency (saved on this computer)
  const [panelOpacity, setPanelOpacity] = useState(() => {
    const saved = Number(localStorage.getItem('billingPanelOpacity'));
    return saved >= 40 && saved <= 100 ? saved : 100;
  });
  useEffect(() => {
    localStorage.setItem('billingPanelOpacity', String(panelOpacity));
  }, [panelOpacity]);

  const handleAddToCart = (product) => {
    // Don't add products with zero stock (the card shows product.quantity)
    const stock = Number(product.quantity);
    if (product.quantity != null && !Number.isNaN(stock) && stock <= 0) {
      alert(`"${product.productName}" is out of stock.`);
      return;
    }

    const salePrice = Number(product.retailSalePrice) || 0;
    const cgst = Number(product.CGST ?? product.cgst) || 0;
    const sgst = Number(product.SGST ?? product.sgst) || 0;
    const hsn = product.HSNCode ?? product.hsnCode ?? product.hsn ?? '-';
    const subCategoryId = product.subCategoryId ?? product.SubCategoryId ?? null;

    setCart((prevCart) => {
      const existing = prevCart.find((item) => item.id === product.id);
      if (existing) {
        return prevCart.map((item) =>
          item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [
        ...prevCart,
        {
          id: product.id,
          name: product.productName,
          price: salePrice,
          originalPrice: salePrice,   // baseline the offer engine prices from
          mrp: Number(product.mrp) || 0,
          cgst,
          sgst,
          hsn,
          subCategoryId,              // needed to match offers
          barcode: product.barcode,
          quantity: 1
        }
      ];
    });
  };
  const [passwordInput, setPasswordInput] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const FREEZE_PASSWORD = '1234';


  const [pettyCashAccepted, setPettyCashAccepted] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(() => {
    return localStorage.getItem('isLoggedIn') === 'true';
  });
  const [isAdmin, setIsAdmin] = useState(() => {
    return localStorage.getItem('isAdmin') === 'true';
  });
  const [counterId, setCounterId] = useState(() => {
    return localStorage.getItem('counterId') || '';
  });
  const [userId, setUserId] = useState(() => {
    return localStorage.getItem('userId') || '';
  });

  const handleLoginSuccess = (adminFlag, cid, uid) => {
    setIsAdmin(adminFlag);
    setCounterId(cid);
    setUserId(uid);
    setIsLoggedIn(true);
    localStorage.setItem('isLoggedIn', 'true');
    localStorage.setItem('isAdmin', String(adminFlag));
    localStorage.setItem('counterId', cid || '');
    localStorage.setItem('userId', uid || '');
  };

  // ── Logout state ────────────────────────────────────────
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [settlementPending, setSettlementPending] = useState(false);

  const clearSession = () => {
    setIsLoggedIn(false);
    setIsAdmin(false);
    setCounterId('');
    setUserId('');
    setPettyCashAccepted(false);
    setLogoutError('');
    setSettlementPending(false);
    localStorage.removeItem('isLoggedIn');
    localStorage.removeItem('isAdmin');
    localStorage.removeItem('counterId');
    localStorage.removeItem('userId');
  };

  const handleAuthToggle = async () => {
    setLogoutError('');
    setSettlementPending(false);

    // Admins have no MLoginLogout record on the backend, so just clear locally
    if (isAdmin) {
      clearSession();
      return;
    }

    setLoggingOut(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/Auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: Number(userId),
          counterId: Number(counterId)
        })
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const msg = data.message || 'Logout failed. Please try again.';
        if (msg.toLowerCase().includes('settlement')) {
          setSettlementPending(true);
        }
        setLogoutError(msg);
        return;
      }

      clearSession();
    } catch (err) {
      console.error('Logout error:', err);
      setLogoutError('Could not reach the server. Please try again.');
    } finally {
      setLoggingOut(false);
    }
  };

  // ── Product data from API ──────────────────────────────
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  // ── Logout state ────────────────────────────────────────


  useEffect(() => {
    if (!settlementPending) return;
    const timer = setTimeout(() => {
      setSettlementPending(false);
      setLogoutError('');
    }, 5000);
    return () => clearTimeout(timer);
  }, [settlementPending]);

  useEffect(() => {
    const fetchProducts = async () => {
      setLoading(true);
      setFetchError('');
      try {
        const response = await fetch(`${API_BASE_URL}/api/Product/GetAll`);
        if (!response.ok) {
          throw new Error(`Request failed with status ${response.status}`);
        }
        const data = await response.json();
        // The API returns { count, products: [...] }
        setProducts(Array.isArray(data) ? data : data.products ?? []);
      } catch (err) {
        setFetchError('Could not load products. Please try again.');
        console.error('Failed to fetch products:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchProducts();
  }, []);

  const handleFreeze = () => {
    setPasswordInput('');
    setUnlockError('');
    setIsFrozen(true);
    localStorage.setItem('isFrozen', 'true');
  };

  const handleUnlock = (e) => {
    e.preventDefault();
    if (passwordInput === FREEZE_PASSWORD) {
      setIsFrozen(false);
      setPasswordInput('');
      setUnlockError('');
      localStorage.removeItem('isFrozen');
    } else {
      setUnlockError('Incorrect password. Try again.');
    }
  };

  const handleNavClick = (view) => (e) => {
    e.preventDefault();
    setActiveView(view);
  };

  if (!isLoggedIn) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }
  if (!isAdmin && !pettyCashAccepted) {
    return (
      <PettyCashCheck
        counterId={counterId}
        userId={userId}
        onAccepted={() => setPettyCashAccepted(true)}
        onDenied={clearSession}
      />
    );
  }

  // Icon-only nav item: shows the emoji/icon always, reveals the
  // label as a tooltip on hover via the .pdt-nav-label span.
  const navItem = (view, label) => (
    <li>
      <a
        href={`#${view}`}
        onClick={handleNavClick(view)}
        className={`pdt-nav-link${activeView === view ? ' pdt-nav-link--active' : ''}`}
        aria-label={label}
      >
        <span className="pdt-nav-icon">{NAV_ICONS[view] ?? '•'}</span>
        <span className="pdt-nav-label">{label}</span>
      </a>
    </li>
  );

  return (
    <>
      <div className={`pos-shell${activeView === 'products' ? ' pos-shell--billing' : ''}${navOpen ? ' pos-shell--nav-open' : ''}`}>
        <nav className="pos-nav">
          <button type="button" className="pos-burger" onClick={() => setNavOpen(!navOpen)} aria-expanded={navOpen} aria-label="Menu">
            ☰ <span>KyzenPos</span>
          </button>
          <ul className="pdt-nav-links">
            {navItem('products', 'POS')}
            {navItem('invoices', 'Invoices')}
            {navItem('invoiceDetail', 'Invoice Detail')}
            {navItem('payment', 'Payment')}
            {navItem('returns', 'Returns')}
            {navItem('report', 'Report')}
            {isAdmin && navItem('admin', 'Admin')}
            {navItem('settings', 'Settings')}
            <li>
              <button onClick={handleFreeze} className="pdt-nav-button" aria-label="Freeze">
                <span className="pdt-nav-icon">{NAV_ICONS.freeze}</span>
                <span className="pdt-nav-label">Freeze</span>
              </button>
            </li>
            <li>
              <button
                onClick={handleAuthToggle}
                className="pdt-nav-button pdt-nav-button--logout"
                disabled={loggingOut}
                aria-label={loggingOut ? 'Logging out...' : 'Logout'}
              >
                <span className="pdt-nav-icon">{NAV_ICONS.logout}</span>
                <span className="pdt-nav-label">
                  {loggingOut ? 'Logging out...' : 'Logout'}
                </span>
              </button>
            </li>
          </ul>
        </nav>

        <div className="pos-right">
          {activeView !== 'products' && (
            <header className="pos-top">
              <h1>{{ products: 'Billing', invoices: 'Invoices', invoiceDetail: 'Invoice detail', payment: 'Payments', returns: 'Returns', report: 'Reports', admin: 'Admin', settings: 'Settings' }[activeView]}</h1>
            </header>
          )}

          {settlementPending && (
            <p className="pdt-alert">
              Settlement pending — please complete today's settlement before logging out.
            </p>
          )}
          {logoutError && !settlementPending && (
            <p className="pdt-alert">{logoutError}</p>
          )}

          {activeView === 'invoices' ? (
            <main className="pdt-content">
              <PurchaseMasterList />
            </main>
          ) : activeView === 'invoiceDetail' ? (
            <main className="pdt-content">
              <PurchaseDetailList />
            </main>
          ) : activeView === 'payment' ? (
            <main className="pdt-content">
              <PaymentList />
            </main>
          ) : activeView === 'returns' ? (
            <main className="pdt-content">
              <ReturnSection />
            </main>
          ) : activeView === 'report' ? (
            <main className="pdt-content">
              <Report />
            </main>
          ) : activeView === 'settings' ? (
            <main className="pdt-content">
              <div className="pos-settings">
                <section>
                  <h3>Theme</h3>
                  <div className="pos-settings-themes">
                    {[['light', '☀️ Light'], ['dark', '🌙 Dark']].map(([value, text]) => (
                      <button type="button" key={value} aria-pressed={theme === value} onClick={() => setTheme(value)}>
                        {text}
                      </button>
                    ))}
                  </div>
                  <ColorWheel value={accent || '#06b6d4'} onChange={setAccent} />
                  <div className="pos-swatches">
                    {[['#4f46e5', 'Indigo'], ['#2563eb', 'Blue'], ['#0d9488', 'Teal'], ['#16a34a', 'Green'], ['#ea580c', 'Orange'], ['#e11d48', 'Rose'], ['#9333ea', 'Purple']].map(([value, name]) => (
                      <button type="button" key={value} style={{ background: value }} aria-label={name} title={name}
                        aria-pressed={accent === value} onClick={() => setAccent(value)} />
                    ))}
                  </div>
                  <button type="button" className="pos-swatch-reset" onClick={() => setAccent('')} disabled={!accent}>
                    Use default colours
                  </button>
                </section>

                <section>
                  <h3>Transparency</h3>
                  <label>
                    <input
                      type="range"
                      min="0"
                      max="60"
                      step="5"
                      aria-label="Billing panel transparency"
                      value={100 - panelOpacity}
                      onChange={(e) => setPanelOpacity(100 - Number(e.target.value))}
                    />
                    <strong>{100 - panelOpacity}%</strong>
                  </label>
                </section>

                <section>
                  <h3>Display</h3>
                  <label>
                    Columns
                    <select value={display.columns} onChange={(e) => changeDisplay('columns', Number(e.target.value))}>
                      {COLUMN_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                  {[['barcode', 'Show barcode'], ['mrp', 'Show MRP'], ['stock', 'Show quantity']].map(([key, text]) => (
                    <label key={key}>
                      {text}
                      <input type="checkbox" checked={display[key]} onChange={(e) => changeDisplay(key, e.target.checked)} />
                    </label>
                  ))}
                  <DeviceSettings />
                </section>
              </div>
            </main>
          ) : activeView === 'admin' ? (
            <main className="pdt-content">
              <Admin />
            </main>
          ) : (
            <main className="pdt-content">
              <ProductListing
                products={products}
                loading={loading}
                fetchError={fetchError}
                onAddToCart={handleAddToCart}
                display={display}
              />
            </main>
          )}
        </div>

        {activeView === 'products' && (
          <div className="pos-bill">
            <BillingSection products={products} cart={cart} setCart={setCart} panelOpacity={panelOpacity} />
          </div>
        )}
      </div>

      {isFrozen && (
        <div className="pdt-overlay">
          <form onSubmit={handleUnlock} className="pdt-unlock-box">
            <h2 className="pdt-unlock-title">Screen Locked</h2>
            <p className="pdt-unlock-text">Enter password to unlock</p>
            <input
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Password"
              autoFocus
              className="pdt-unlock-input"
            />
            {unlockError && <p className="pdt-unlock-error">{unlockError}</p>}
            <button type="submit" className="pdt-unlock-button">
              Unlock
            </button>
          </form>
        </div>
      )}
    </>
  );
}

export default Pdtsection;