import './App.css'
import Pdtsection from './Components/pdtsection'
import { Routes, Route } from "react-router-dom";

import CouponVoucher from './Components/Offers/CouponVoucher';
import ProductDiscounts from './Components/Offers/ProductDiscount/ProductDiscounts';
import WhatsAppCampaignManager from './Components/WhatsAppCampaignManager';
import InboxPage from './Components/mfwp/InboxPage';
import MyChatsPage from './Components/mfwp/MyChatsPage';
import AdminPage from './Components/mfwp/AdminPage';
import { auditRoutes } from "./Components/Audit/routes";
import { rackRoutes } from "./Components/Rack/rackRoutes";
import StoreLogin, { RequireStoreUser } from './Components/Store/StoreLogin';
import StorePanel from './Components/Store/StorePanel';
import PurchasePriceScanner from './Components/GetPurchasePrice/PurchasePriceScanner';

function App() {
  return (
    <Routes>
      <Route path="/" element={<Pdtsection />} />
      <Route path="/whatsappcampaign" element={<WhatsAppCampaignManager />} />
      <Route path="/inbox" element={<InboxPage />} />
      <Route path="/minewp" element={<MyChatsPage />} />
      <Route path="/adminwp" element={<AdminPage />} />

      {/* Store: login first, then the panel (only for logged-in store users).
          Offers, Accounts, Sales and the Product stock report are tabs inside the panel,
          so they no longer have routes of their own. */}
      <Route path="/store-login" element={<StoreLogin />} />
      <Route path="/store" element={<RequireStoreUser><StorePanel /></RequireStoreUser>} />

      {/* Purchase price scanner: normally opened from the "Purchase price" tab in the store panel.
          This route is only a direct link to the same page, and also needs a store login. */}
      <Route
        path="/purchase-price"
        element={
          <RequireStoreUser>
            <div className="sp-page"><main className="sp-main"><PurchasePriceScanner /></main></div>
          </RequireStoreUser>
        }
      />

      {/* Sub-pages the Offers tab links to; only reachable once logged in to the store. */}
      <Route path="/offers/coupon" element={<RequireStoreUser><CouponVoucher /></RequireStoreUser>} />
      <Route path="/offers/product" element={<RequireStoreUser><ProductDiscounts /></RequireStoreUser>} />

      {auditRoutes}   {/* all audit routes */}
      {rackRoutes}    {/* all rack routes */}
    </Routes>
  )
}

export default App