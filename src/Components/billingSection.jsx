import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  ShoppingCart, Trash2, X, Minus, Plus, Search, UserPlus,
  FileText, Save, CreditCard
} from 'lucide-react';
import './billingSection.css';
import AddCustomer from './addCustomer';
import Quotation from './quotation';
import Payment from './payment';
import InvoiceBill from './invoiceBill';
import { safeBuildBillLines, safeEvaluate, applyCoupon, offersForProduct } from './offerEngine';

// Normal POS calls (invoice number, coupons, addTransaction) -> dummy POS API
const API_BASE_URL = 'https://gripstyleapi.runasp.net';
// Offer controller (api/MOffer) -> official GripStyle API
const OFFER_API_BASE_URL = 'https://gripstyleapi.runasp.net';
const WA_SERVICE_URL = 'http://localhost:4001'; // change to your Baileys service URL once deployed
const WA_API_KEY = 'your-long-random-secret';
// Cart value API (api/MysteryBox/SaveCartValue) lives in the other project.
// Same host as above; change this one line if that project is deployed on a different URL.
const MYSTERY_API_BASE_URL = API_BASE_URL;

const buildInvoiceMessageText = ({
  invoiceNumber, customerName, items = [], totalAmount = 0, discount = 0, taxAmount = 0, payableAmount = 0
}) => {
  const itemLines = items
    .map((item) => `- ${item.name} x${item.quantity} - Rs.${(item.price * item.quantity).toFixed(2)}`)
    .join('\n');

  return [
    `Invoice: ${invoiceNumber}`,
    customerName ? `Customer: ${customerName}` : null,
    '',
    itemLines,
    '',
    `Total: Rs.${totalAmount.toFixed(2)}`,
    discount > 0 ? `Discount: Rs.${discount.toFixed(2)}` : null,
    `Tax: Rs.${taxAmount.toFixed(2)}`,
    `Payable: Rs.${payableAmount.toFixed(2)}`,
    '',
    'Thank you for your business!'
  ].filter(Boolean).join('\n');
};

const sendInvoiceViaWhatsApp = async ({ phoneNumber, invoiceNumber, customerName, message }) => {
  if (!phoneNumber || !message) {
    console.warn('Skipping WhatsApp send: missing phone number or message');
    return;
  }
  try {
    const res = await fetch(`${WA_SERVICE_URL}/send-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': WA_API_KEY },
      body: JSON.stringify({ phoneNumber, invoiceNumber, customerName, message })
    });
    const data = await res.json();
    if (!data.success) console.error('WhatsApp send failed:', data.message);
    else console.log('✅ Invoice sent via WhatsApp');
  } catch (err) {
    console.error('WhatsApp send error (non-blocking):', err);
  }
};

// Format: GSC{counterId}-{ddMMyyyy}/{serial padded to 4 digits}. Read-only peek.
const peekInvoiceNumber = async () => {
  const counterId = localStorage.getItem('counterId') || '0';
  let lastSerial = 0;
  try {
    const res = await fetch(`${API_BASE_URL}/GetCounterInvoiceNumber?counterId=${counterId}`);
    if (res.ok) lastSerial = await res.json();
  } catch (err) {
    console.error('Failed to fetch last invoice number:', err);
  }
  const nextSerial = Number(lastSerial) || 0;
  const today = new Date();
  const dd = String(today.getDate()).padStart(2, '0');
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const yyyy = today.getFullYear();
  return `GSC${counterId}-${dd}${mm}${yyyy}/${String(nextSerial).padStart(4, '0')}`;
};

// Returns the product's available stock, or null if the products API doesn't expose it
// (unknown stock is never treated as zero, so billing isn't blocked by missing data).
const getStock = (product) => {
  const raw = product.quantity ?? product.Quantity ?? product.stock ?? product.Stock ?? product.availableQuantity;
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isNaN(n) ? null : n;
};
const isOutOfStock = (product) => {
  const stock = getStock(product);
  return stock !== null && stock <= 0;
};

// Spreads the manual (whole-bill) discount over the bill lines in proportion to
// each line's value. Works in paise, so the lines always add up to the payable amount.
const spreadDiscount = (lines, discountAmount) => {
  const values = lines.map((l) => l.price * l.quantity);
  const gross = values.reduce((s, v) => s + v, 0);
  if (!(discountAmount > 0) || !(gross > 0)) return lines;

  const target = Math.round((gross - discountAmount) * 100);
  const exact = values.map((v) => (v / gross) * target);
  const paise = exact.map(Math.floor);
  const spare = target - paise.reduce((s, v) => s + v, 0);
  exact
    .map((v, i) => [v - paise[i], i])
    .sort((a, b) => b[0] - a[0])
    .slice(0, spare)
    .forEach(([, i]) => { paise[i] += 1; });

  return lines.map((l, i) => ({ ...l, price: paise[i] / 100 / l.quantity }));
};

function BillingSection({ products = [], cart = [], setCart, panelOpacity = 100 }) {
  const [isCustomerWindowOpen, setIsCustomerWindowOpen] = useState(false);
  const [isQuotationListOpen, setIsQuotationListOpen] = useState(false);
  const [isPaymentWindowOpen, setIsPaymentWindowOpen] = useState(false);
  const [itemSearchTerm, setItemSearchTerm] = useState('');

  const [invoiceNumber, setInvoiceNumber] = useState(null);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [discountByInvoice, setDiscountByInvoice] = useState({});
  const [paymentsByInvoice, setPaymentsByInvoice] = useState({});

  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponError, setCouponError] = useState('');
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);

  const [otpValue, setOtpValue] = useState('');
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpError, setOtpError] = useState('');

  const [completedInvoice, setCompletedInvoice] = useState(null);
  const [isSubmittingTransaction, setIsSubmittingTransaction] = useState(false);
  const [transactionError, setTransactionError] = useState('');
  const [postSaleWarning, setPostSaleWarning] = useState('');

  // ── Cart value (saved against the customer's phone number) ──
  const [cartPhone, setCartPhone] = useState('');
  const [cartAmount, setCartAmount] = useState('');
  const [isSavingCart, setIsSavingCart] = useState(false);
  const [cartSaveMsg, setCartSaveMsg] = useState(null); // { ok, text }

  // ── Offers (never block billing) ──
  const [offers, setOffers] = useState([]);
  const [dismissedReminders, setDismissedReminders] = useState(new Set());
  const [toast, setToast] = useState('');
  const [offersOpen, setOffersOpen] = useState(false); // Offers panel is collapsed by default
  const seenReminderIds = useRef(new Set());
  const toastTimer = useRef(null);

  const searchInputRef = useRef(null);

  const focusSearchInput = () => {
    setTimeout(() => searchInputRef.current?.focus(), 50);
  };

  useEffect(() => {
    focusSearchInput();
  }, []);

  // Load live offers once. If this fails, billing just carries on without offers.
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${OFFER_API_BASE_URL}/api/MOffer?onlyLive=true`);
        if (res.ok) setOffers(await res.json());
      } catch (e) {
        console.error('Failed to load offers (billing continues without them)', e);
      }
    })();
  }, []);

  // Barcode -> { subCategoryId, groupIds } from the official API (api/MOffer/product-memberships).
  // Offers are tied to sub-categories AND to custom groups (temp groups). The POS products API
  // may return neither, so this fills the gap for items added from ANY place (grid or search box).
  // groupIds lists the ACTIVE groups the barcode belongs to; the offer engine uses it so a
  // group slot matches only the barcodes inside that group, not the whole sub-category.
  const [membershipByBarcode, setMembershipByBarcode] = useState({});
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${OFFER_API_BASE_URL}/api/MOffer/product-memberships`);
        if (!res.ok) return;
        const rows = await res.json();
        const map = {};
        rows.forEach((r) => {
          const bc = r.barcode ?? r.Barcode;
          if (bc == null) return;
          map[String(bc).trim()] = {
            subCategoryId: r.subCategoryId ?? r.SubCategoryId ?? null,
            groupIds: r.groupIds ?? r.GroupIds ?? []
          };
        });
        setMembershipByBarcode(map);
      } catch (e) {
        console.error('Failed to load product memberships (offers may not match)', e);
      }
    })();
  }, []);

  const membershipOf = (p) => membershipByBarcode[String(p?.barcode ?? '').trim()];
  const resolveSubCat = (p) =>
    p.subCategoryId ?? p.SubCategoryId ?? membershipOf(p)?.subCategoryId ?? null;
  const resolveGroupIds = (p) => membershipOf(p)?.groupIds ?? [];

  // Cart with subCategoryId guaranteed where it can be resolved
  // Resolution order for a cart item: its own field -> the product list entry
  // (same id) -> the barcode map. This is what makes items added from the
  // product grid behave exactly like items added from the search box.
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const enrichedCart = useMemo(
    () =>
      cart.map((i) => {
        const src = productById.get(i.id);
        const subCategoryId = i.subCategoryId ?? (src ? resolveSubCat(src) : null) ?? resolveSubCat(i);
        // groupIds: which custom groups this barcode is in (used for group offer slots)
        const groupIds = resolveGroupIds(i.barcode != null ? i : src ?? i);
        return { ...i, subCategoryId, groupIds };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cart, productById, membershipByBarcode]
  );

  const prevCartLengthRef = useRef(cart.length);
  useEffect(() => {
    if (cart.length > prevCartLengthRef.current) focusSearchInput();
    prevCartLengthRef.current = cart.length;
  }, [cart]);

  // ── Latest entry: the item just added OR whose quantity just went up ──
  const [latest, setLatest] = useState({ id: null, tick: 0 });
  const prevQtyRef = useRef(new Map());
  const itemsRef = useRef(null);
  useEffect(() => {
    const changed = cart.filter((i) => i.quantity > (prevQtyRef.current.get(i.id) ?? 0));
    prevQtyRef.current = new Map(cart.map((i) => [i.id, i.quantity]));
    if (changed.length) setLatest((l) => ({ id: changed[changed.length - 1].id, tick: l.tick + 1 }));
  }, [cart]);
  useEffect(() => {
    const box = itemsRef.current;
    const row = box?.querySelector('.bs-row--latest');
    if (!row) return;
    const b = box.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const head = box.querySelector('thead')?.offsetHeight ?? 0;
    if (r.top < b.top + head) box.scrollTop -= b.top + head - r.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
  }, [latest]);

  // ── Derived bill lines: offers first, then coupon (honouring immuneToCoupon) ──
  const engineLines = useMemo(() => safeBuildBillLines(enrichedCart, offers), [enrichedCart, offers]);
  const { lines: billLines, overriddenOfferIds } = useMemo(
    () => applyCoupon(engineLines, appliedCoupon),
    [engineLines, appliedCoupon]
  );
  const { applications, reminders } = useMemo(() => safeEvaluate(enrichedCart, offers), [enrichedCart, offers]);

  // Collapse repeated applications of the same offer into a single row
  // (e.g. 25 x "paper soap off" -> one row with count 25 and the total saved)
  const groupedApplications = useMemo(() => {
    const map = new Map();
    applications.forEach((a) => {
      const id = a.offer.id;
      const g = map.get(id) ?? { offer: a.offer, count: 0, saved: 0 };
      g.count += 1;
      g.saved += Number(a.discount) || 0;
      map.set(id, g);
    });
    return [...map.values()];
  }, [applications]);

  const totalOfferSavings = groupedApplications.reduce((s, g) => s + g.saved, 0);

  // A coupon overrides non-immune offers, so reminding about them is just noise
  const visibleReminders = reminders.filter(
    (r) => !dismissedReminders.has(r.id) && !(appliedCoupon && !r.offer.immuneToCoupon)
  );

  // Pop a toast once per brand-new reminder
  useEffect(() => {
    const fresh = reminders.filter((r) => !seenReminderIds.current.has(r.id));
    fresh.forEach((r) => seenReminderIds.current.add(r.id));
    if (fresh.length) {
      setToast(fresh[0].message);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(''), 6000);
    }
  }, [reminders]);

  const resetOfferUi = () => {
    seenReminderIds.current = new Set();
    setDismissedReminders(new Set());
    setToast('');
  };

  const discount = discountByInvoice[invoiceNumber] ?? 0;

  const handleDiscountChange = (value) => {
    setDiscountByInvoice((prev) => ({ ...prev, [invoiceNumber]: value }));
  };

  // ── Amounts (all read billLines, which already carry offer + coupon prices) ──
  const totalAmount = billLines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  // Pre-coupon total, used for coupon eligibility checks
  const preCouponTotal = engineLines.reduce((sum, l) => sum + l.price * l.quantity, 0);

  const safeDiscount = Math.min(Math.max(Number(discount) || 0, 0), totalAmount);
  const payableAmount = totalAmount - safeDiscount;
  // Bill lines with the manual discount shared out: used for the table, tax, sale and receipt
  const netLines = spreadDiscount(billLines, safeDiscount);

  const taxableAmount = netLines.reduce((sum, l) => {
    const cgst = Number(l.cgst) || 0;
    return sum + (l.price * l.quantity) / (100 + 2 * cgst) * 100;
  }, 0);
  const taxAmount = netLines.reduce((sum, l) => {
    const cgst = Number(l.cgst) || 0;
    const taxable = (l.price * l.quantity) / (100 + 2 * cgst) * 100;
    return sum + taxable * (cgst / 100) * 2;
  }, 0);

  const totalCouponDiscount = billLines.reduce((s, l) => s + (l.couponOff || 0) * l.quantity, 0);

  const currentPayments = paymentsByInvoice[invoiceNumber] ?? [];
  const amountPaid = currentPayments.reduce((sum, p) => sum + p.amount, 0);

  // Auto-fill the Save Cart Value fields from the bill: the customer's number and the payable amount.
  // They stay editable, and refill whenever the customer or the payable amount changes.
  useEffect(() => {
    const ph = String(selectedCustomer?.mobileNumber ?? selectedCustomer?.phoneNumber ?? '')
      .replace(/\D/g, '')
      .slice(-10);
    if (ph) setCartPhone(ph);
  }, [selectedCustomer]);

  useEffect(() => {
    setCartAmount(payableAmount > 0 ? String(Math.round(payableAmount)) : '');
    setCartSaveMsg(null);
  }, [payableAmount]);

  // ── Save cart value for the customer's phone number (adds the number if new, else updates) ──
  const handleSaveCartValue = async () => {
    // keep the last 10 digits so "+91 98765 43210" also works
    const phone = cartPhone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(phone)) {
      setCartSaveMsg({ ok: false, text: 'Enter a valid 10 digit mobile number.' });
      return;
    }
    const amount = Math.round(Number(cartAmount));
    if (cartAmount === '' || Number.isNaN(amount) || amount < 0) {
      setCartSaveMsg({ ok: false, text: 'Enter a valid cart amount.' });
      return;
    }

    setIsSavingCart(true);
    setCartSaveMsg(null);
    try {
      const res = await fetch(`${MYSTERY_API_BASE_URL}/api/MysteryBox/SaveCartValue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: phone, cartValue: amount })
      });
      let data = null;
      try { data = await res.json(); } catch { /* empty body */ }
      if (!res.ok) throw new Error(data?.message || `Request failed with status ${res.status}`);
      setCartSaveMsg({ ok: true, text: `${data.message} (₹${data.cartValue})` });
    } catch (err) {
      setCartSaveMsg({ ok: false, text: err.message || 'Could not save the cart value.' });
    } finally {
      setIsSavingCart(false);
    }
  };

  // ── Coupon apply/remove ──
  const handleApplyCoupon = async () => {
    const code = couponCode.trim();
    if (!code) { setCouponError('Enter a coupon code.'); return; }
    const phoneNumber = selectedCustomer?.mobileNumber ?? selectedCustomer?.phoneNumber;
    if (!phoneNumber) { setCouponError('Add a customer before applying a coupon.'); return; }

    setIsApplyingCoupon(true);
    setCouponError('');
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/CouponRedemption/CouponCodeVerification?couponCode=${encodeURIComponent(code)}&phoneNumber=${encodeURIComponent(phoneNumber)}&purchaseAmount=${Math.round(preCouponTotal)}`
      );
      const result = await res.json();

      if (!res.ok) {
        throw new Error((typeof result === 'string' ? result : result?.message) || 'Invalid or expired coupon code.');
      }

      const verifiedCoupon = {
        code,
        raw: result,
        couponAssignmentId: result.couponAssignmentId ?? result.CouponAssignmentId,
        customerId: result.customerId ?? result.CustomerId,
        requiresOtp: result.requiresOtp ?? result.RequiresOtp ?? false,
        verified: result.verified ?? result.Verified ?? false,
        verifiedAt: new Date().toISOString()
      };

      setAppliedCoupon(verifiedCoupon);
      try {
        localStorage.setItem(`verifiedCoupon_${invoiceNumber ?? 'pending'}`, JSON.stringify(verifiedCoupon));
      } catch (storageErr) {
        console.error('Failed to persist verified coupon to localStorage:', storageErr);
      }
    } catch (err) {
      setAppliedCoupon(null);
      setCouponError(err.message || 'Could not apply coupon.');
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponCode('');
    setCouponError('');
    setOtpValue('');
    setOtpError('');
    try {
      localStorage.removeItem(`verifiedCoupon_${invoiceNumber ?? 'pending'}`);
    } catch (storageErr) {
      console.error('Failed to clear verified coupon from localStorage:', storageErr);
    }
  };

  const handleVerifyOtp = async () => {
    if (!appliedCoupon) return;
    const otpVal = Number(otpValue);
    if (!otpVal) { setOtpError('Enter the OTP sent to the customer.'); return; }

    setIsVerifyingOtp(true);
    setOtpError('');
    try {
      const res = await fetch(`${API_BASE_URL}/api/CouponRedemption/CouponOtpVerification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          couponAssignmentId: appliedCoupon.couponAssignmentId,
          customerId: appliedCoupon.customerId,
          otpVal
        })
      });
      const result = await res.json();
      if (!res.ok) {
        throw new Error((typeof result === 'string' ? result : result?.message) || 'Invalid or expired OTP.');
      }

      const verifiedCoupon = { ...appliedCoupon, verified: true };
      setAppliedCoupon(verifiedCoupon);
      setOtpValue('');
      try {
        localStorage.setItem(`verifiedCoupon_${invoiceNumber ?? 'pending'}`, JSON.stringify(verifiedCoupon));
      } catch (storageErr) {
        console.error('Failed to persist OTP-verified coupon to localStorage:', storageErr);
      }
    } catch (err) {
      setOtpError(err.message || 'Could not verify OTP.');
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const redeemAppliedCoupon = async () => {
    if (!appliedCoupon?.couponAssignmentId || !appliedCoupon?.customerId) {
      return { success: false, message: 'Missing coupon assignment/customer id.' };
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/CouponRedemption/RedeemCoupon`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          couponAssignmentId: appliedCoupon.couponAssignmentId,
          customerId: appliedCoupon.customerId,
          verified: appliedCoupon.verified === true
        })
      });
      const result = await res.json();
      if (!res.ok) return { success: false, message: result?.message || 'Coupon redemption failed.' };
      return { success: true, result };
    } catch (err) {
      return { success: false, message: err.message || 'Coupon redemption error.' };
    }
  };

  // NOTE: the old "bake coupon into cart prices" effect is gone. Cart items now
  // keep price = originalPrice; offers and coupons are applied on billLines.

  const handleAddFromSearch = (product) => {
    if (!invoiceNumber) {
      alert('Please add a customer before adding items.');
      return;
    }
    if (isOutOfStock(product)) {
      setToast(`"${product.productName}" is out of stock and was not added.`);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(''), 4000);
      setItemSearchTerm('');
      focusSearchInput();
      return;
    }
    const salePrice = Number(product.retailSalePrice) || 0;
    const mrp = Number(product.mrp) || 0;
    const cgst = Number(product.cgst) || 0;
    const sgst = Number(product.sgst) || 0;
    const hsn = product.HSNCode ?? product.hsnCode ?? '-';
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
          originalPrice: salePrice,
          mrp, cgst, sgst,
          barcode: product.barcode,
          hsn,
          subCategoryId, // needed for offer matching
          quantity: 1
        }
      ];
    });
    setItemSearchTerm('');
    focusSearchInput();
  };

  const increaseCount = (id) => {
    setCart(cart.map((item) => (item.id === id ? { ...item, quantity: item.quantity + 1 } : item)));
  };

  const decreaseCount = (id) => {
    setCart((prevCart) => {
      const item = prevCart.find((i) => i.id === id);
      if (item && item.quantity <= 1) return prevCart.filter((i) => i.id !== id);
      return prevCart.map((i) => (i.id === id ? { ...i, quantity: i.quantity - 1 } : i));
    });
  };

  const handleSaveQuotation = () => {
    const quotation = {
      invoiceNumber,
      customer: selectedCustomer,
      cart,
      discount,
      coupon: appliedCoupon,
      payments: paymentsByInvoice[invoiceNumber] ?? [],
      savedAt: new Date().toISOString()
    };
    const existing = JSON.parse(localStorage.getItem('savedQuotations') || '[]');
    const updated = [...existing.filter((q) => q.invoiceNumber !== invoiceNumber), quotation];
    localStorage.setItem('savedQuotations', JSON.stringify(updated));
    alert(`Quotation ${invoiceNumber} saved.`);
  };

  const handleLoadQuotation = async (quotation) => {
    const freshInvoiceNumber = await peekInvoiceNumber();
    setInvoiceNumber(freshInvoiceNumber);
    setSelectedCustomer(quotation.customer ?? null);
    setCart(quotation.cart ?? []);
    if (quotation.discount !== undefined) {
      setDiscountByInvoice((prev) => ({ ...prev, [freshInvoiceNumber]: quotation.discount }));
    }
    if (quotation.payments?.length) {
      setPaymentsByInvoice((prev) => ({ ...prev, [freshInvoiceNumber]: quotation.payments }));
    }
    setAppliedCoupon(quotation.coupon ?? null);
    setCouponCode('');
    setCouponError('');
    setOtpValue('');
    setOtpError('');
    resetOfferUi();
    setIsQuotationListOpen(false);
    focusSearchInput();
  };

  const handleCustomerAdded = async (customer) => {
    setSelectedCustomer(customer);
    const nextInvoiceNumber = await peekInvoiceNumber();
    setInvoiceNumber(nextInvoiceNumber);
    setIsCustomerWindowOpen(false);
    setCouponCode('');
    setAppliedCoupon(null);
    setCouponError('');
    setOtpValue('');
    setOtpError('');
    resetOfferUi();
    try {
      localStorage.removeItem('verifiedCoupon_pending');
    } catch (storageErr) {
      console.error('Failed to clear pending verified coupon from localStorage:', storageErr);
    }
    focusSearchInput();
  };

  const searchResults = itemSearchTerm.trim() === ''
    ? []
    : products.filter((p) => {
        const term = itemSearchTerm.toLowerCase();
        return (p.productName ?? '').toLowerCase().includes(term) || (p.barcode ?? '').toLowerCase().includes(term);
      });

  // Enter / scanner: an exact barcode wins, otherwise the first in-stock match
  const submitCode = (raw) => {
    const term = raw.trim().toLowerCase();
    if (!term) return;
    const has = (v) => (v ?? '').toLowerCase().includes(term);
    const matches = products.filter((p) => has(p.productName) || has(p.barcode));
    const product =
      products.find((p) => (p.barcode ?? '').trim().toLowerCase() === term) ??
      matches.find((p) => !isOutOfStock(p)) ?? matches[0];
    if (product) handleAddFromSearch(product);
    else {
      setToast(`No product found for "${raw.trim()}".`);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(''), 4000);
    }
    setItemSearchTerm(''); // the next scan must start from an empty box
  };
  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter') submitCode(e.target.value);
  };

  // ── Catch typing and scans from anywhere on the billing screen ──
  const scanRef = useRef({ text: '', last: 0, field: null, before: '' });
  const keyHandlerRef = useRef(() => {});
  keyHandlerRef.current = (e) => {
    if (isCustomerWindowOpen || isQuotationListOpen || isPaymentWindowOpen || completedInvoice ||
        document.querySelector('.pdt-overlay, .cds-overlay')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const scan = scanRef.current;
    const fast = e.timeStamp - scan.last < 50; // scanners type far faster than people

    if (e.key === 'Enter') {
      // A scan that landed in another box (discount, coupon, phone...): undo it and bill the item
      if (fast && scan.field && scan.text.length >= 4) {
        e.preventDefault();
        e.stopPropagation();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(scan.field, scan.before);
        scan.field.dispatchEvent(new Event('input', { bubbles: true }));
        searchInputRef.current?.focus();
        submitCode(scan.text);
      }
      scan.text = '';
      return;
    }
    if (e.key.length !== 1 || e.key === ' ' && !scan.text) return;

    if (!fast) {
      const el = e.target;
      scan.text = '';
      scan.field = null;
      if (el instanceof HTMLInputElement && !['range', 'checkbox', 'radio'].includes(el.type)) {
        if (el !== searchInputRef.current) {
          scan.field = el;
          scan.before = el.value;
        }
      } else if (!(el instanceof HTMLTextAreaElement)) {
        searchInputRef.current?.focus(); // this same keystroke now lands in the search box
      }
    }
    scan.text += e.key;
    scan.last = e.timeStamp;
  };
  useEffect(() => {
    const onKey = (e) => keyHandlerRef.current(e);
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const handleUpdatePayments = (newPayments) => {
    setPaymentsByInvoice((prev) => ({ ...prev, [invoiceNumber]: newPayments }));
  };

  // ── Finalize sale ──
  const handlePaymentComplete = async () => {
    if (appliedCoupon?.requiresOtp && !appliedCoupon?.verified) {
      setTransactionError('Verify the coupon OTP before completing the sale.');
      return;
    }

    setIsSubmittingTransaction(true);
    setTransactionError('');
    setPostSaleWarning('');

    const counterId = localStorage.getItem('counterId');
    if (!counterId) {
      setTransactionError('Counter ID missing — please log in again before completing the sale.');
      setIsSubmittingTransaction(false);
      return;
    }

    const finalInvoiceNumber = await peekInvoiceNumber();

    const payload = {
      phoneNumber: selectedCustomer?.mobileNumber ?? selectedCustomer?.phoneNumber,
      invoiceNumber: finalInvoiceNumber,
      totalAmount: payableAmount, // the manual discount is already inside the item prices
      discount: 0, // discount is no longer reported to the customer purchase master
      couponCode: appliedCoupon?.code ?? null,
      payableAmount,
      counterId: Number(counterId),
      // One entry per bill line: the same product can appear more than once
      // (once per offer application, plus a plain line).
      items: netLines.map((item) => {
        const mrp = Number(item.mrp) || item.price;
        const itemDiscount = Math.max(mrp - item.price, 0) * item.quantity;
        return {
          productId: item.id,
          quantity: item.quantity,
          salePrice: item.price,
          mrp,
          discount: itemDiscount,
          afterTaxation: item.price * item.quantity,
          hsnCode: item.hsn,
          offerId: item.offerId ?? null
        };
      }),
      payments: currentPayments.map((p) => ({
        paymentMethod: p.method,
        bankAccountNumber: p.bankAccountNumber ?? null,
        amountPaid: p.amount
      }))
    };

    try {
      const response = await fetch(`${API_BASE_URL}/addTransaction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const result = await response.json();

      if (!response.ok) {
        throw new Error(result?.message || `Request failed with status ${response.status}`);
      }

      const finalizedInvoiceNumber = result?.invoiceNumber || finalInvoiceNumber;

      // netLines already include the manual discount, so it is not added again
      const totalSaved =
        netLines.reduce((s, l) => s + Math.max((Number(l.mrp) || l.price) - l.price, 0) * l.quantity, 0);

      const customerName = selectedCustomer?.customerName ?? selectedCustomer?.name;
      sendInvoiceViaWhatsApp({
        phoneNumber: payload.phoneNumber,
        invoiceNumber: finalizedInvoiceNumber,
        customerName,
        message: buildInvoiceMessageText({
          invoiceNumber: finalizedInvoiceNumber,
          customerName,
          items: netLines,
          totalAmount: payableAmount,
          discount: totalSaved,
          taxAmount,
          payableAmount
        })
      });

      if (appliedCoupon?.verified) {
        const redemption = await redeemAppliedCoupon();
        if (!redemption.success) {
          console.error('Coupon redemption failed after sale completed:', redemption.message);
          setPostSaleWarning(
            `Sale completed, but the coupon "${appliedCoupon.code}" could not be redeemed: ${redemption.message}`
          );
        }
      }

      setCompletedInvoice({
        invoiceNumber: finalizedInvoiceNumber,
        customer: selectedCustomer,
        cart: netLines, // receipt gets the split lines
        totalAmount: payableAmount,
        discount: safeDiscount,
        couponDiscount: totalCouponDiscount,
        couponCode: appliedCoupon?.code ?? null,
        taxAmount,
        payableAmount,
        payments: currentPayments,
        completedAt: new Date().toISOString()
      });

      const existingQuotations = JSON.parse(localStorage.getItem('savedQuotations') || '[]');
      localStorage.setItem(
        'savedQuotations',
        JSON.stringify(existingQuotations.filter((q) => q.invoiceNumber !== invoiceNumber))
      );

      setPaymentsByInvoice((prev) => {
        const updated = { ...prev };
        delete updated[invoiceNumber];
        return updated;
      });
      setDiscountByInvoice((prev) => {
        const updated = { ...prev };
        delete updated[invoiceNumber];
        return updated;
      });

      setIsPaymentWindowOpen(false);
      focusSearchInput();
    } catch (err) {
      console.error('Transaction failed:', err);
      setTransactionError(err.message || 'Transaction failed. Please try again.');
    } finally {
      setIsSubmittingTransaction(false);
    }
  };

  const handleCloseReceipt = () => {
    try {
      localStorage.removeItem(`verifiedCoupon_${invoiceNumber ?? 'pending'}`);
    } catch (storageErr) {
      console.error('Failed to clear verified coupon from localStorage:', storageErr);
    }
    setCompletedInvoice(null);
    setCart([]);
    setSelectedCustomer(null);
    setInvoiceNumber(null);
    setCouponCode('');
    setAppliedCoupon(null);
    setCouponError('');
    setOtpValue('');
    setOtpError('');
    setPostSaleWarning('');
    resetOfferUi();
    focusSearchInput();
  };

  const paymentBlocked =
    !invoiceNumber || cart.length === 0 || (appliedCoupon?.requiresOtp && !appliedCoupon?.verified);

  // ── F5 opens Payment (and no longer reloads the page, which would lose the cart) ──
  const openPaymentRef = useRef(() => {});
  openPaymentRef.current = () => {
    const anotherWindowOpen =
      isCustomerWindowOpen || isQuotationListOpen || completedInvoice || document.querySelector('.pdt-overlay');
    if (!paymentBlocked && !anotherWindowOpen) setIsPaymentWindowOpen(true);
  };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'F5' || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      openPaymentRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Remove one product (all of its offer lines) ──
  const removeItem = (id) => setCart((prevCart) => prevCart.filter((i) => i.id !== id));

  // Manual discount and recorded payments are keyed by invoice number, and the same
  // number is handed out again until a sale completes, so they must be cleared too.
  const forgetInvoiceAmounts = () => {
    const drop = (prev) => {
      const next = { ...prev };
      delete next[invoiceNumber];
      return next;
    };
    setDiscountByInvoice(drop);
    setPaymentsByInvoice(drop);
  };

  // Empties the items, keeps the customer
  const handleClearBill = () => {
    if (!window.confirm('Remove all items from this bill?')) return;
    setCart([]);
    forgetInvoiceAmounts();
    focusSearchInput();
  };

  // Abandons the whole bill (saved quotations are kept)
  const handleCancelBill = () => {
    if (!window.confirm('Cancel this bill? The customer and all items will be removed.')) return;
    forgetInvoiceAmounts();
    handleCloseReceipt();
    setCouponCode('');
    setTransactionError('');
  };

  // ── Display-only figures ──
  const gstRates = [...new Set(billLines.map((l) => Number(l.cgst) || 0))];
  const rateLabel = gstRates.length === 1 ? ` (${gstRates[0]}%)` : '';
  const money = (n) =>
    `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <aside className="billing-sidebar bs-sidebar" style={{ '--bs-alpha': panelOpacity / 100 }}>

      {toast && (
        <div className="bs-offer-toast" onClick={() => setToast('')}>💡 {toast}</div>
      )}

      <div className="bs-card">
        <header className="bs-header">
          <div className="bs-title">
            <ShoppingCart size={22} />
            <div>
              <h2>Current Bill</h2>
              <span>{invoiceNumber ? `Invoice #${invoiceNumber}` : 'No customer added yet'}</span>
            </div>
          </div>
          <div className="bs-header-actions">
            <button className="bs-header-button" onClick={() => setIsCustomerWindowOpen(true)}>
              <UserPlus size={15} /> Add Customer
            </button>
            <button
              className="bs-header-button"
              onClick={handleClearBill}
              disabled={cart.length === 0 || amountPaid > 0}
              title={amountPaid > 0 ? 'Remove the recorded payments first' : 'Remove all items'}
            >
              <Trash2 size={15} /> Clear Bill
            </button>
          </div>
        </header>

        <div className="bs-body">
          {selectedCustomer && (
            <div className="bs-customer-info">
              <span className="bs-customer-name">{selectedCustomer.customerName ?? selectedCustomer.name}</span>
              <span className="bs-customer-number">{selectedCustomer.mobileNumber ?? selectedCustomer.phoneNumber}</span>
              <span className="bs-customer-wallet">
                Wallet: ₹{Number(selectedCustomer.currentBalance ?? selectedCustomer.walletValue ?? 0).toFixed(2)}
              </span>
            </div>
          )}

          <div className="bs-search-wrapper">
            <Search size={16} className="bs-search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search to add item..."
              value={itemSearchTerm}
              onChange={(e) => setItemSearchTerm(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              className="bs-search-input"
            />
            {searchResults.length > 0 && (
              <ul className="bs-dropdown">
                {searchResults.map((product) => (
                  <li
                    key={product.id}
                    onClick={() => handleAddFromSearch(product)}
                    className={`bs-dropdown-item${isOutOfStock(product) ? ' bs-dropdown-item--out' : ''}`}
                  >
                    <div className="bs-dropdown-item-info">
                      <span>{product.productName}</span>
                      <span className="bs-dropdown-barcode">Barcode: {product.barcode}</span>
                      {isOutOfStock(product) && <span className="bs-stock-out">Out of stock</span>}
                      {offersForProduct({ ...product, subCategoryId: resolveSubCat(product), groupIds: resolveGroupIds(product) }, offers).map((o) => (
                        <span key={o.id} className="bs-offer-badge">🏷 {o.name}</span>
                      ))}
                    </div>
                    <strong>₹{Number(product.retailSalePrice).toFixed(2)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bs-items" ref={itemsRef}>
            <table className="bs-table">
              <thead>
                <tr>
                  <th className="bs-col-no">#</th>
                  <th>Product</th>
                  <th className="bs-center">Qty</th>
                  <th className="bs-right">Rate</th>
                  <th className="bs-right">Discount</th>
                  <th className="bs-right">Amount</th>
                  <th className="bs-col-remove" aria-label="Remove"></th>
                </tr>
              </thead>
              <tbody>
                {netLines.map((product, index) => {
                  const mrp = Number(product.mrp) || product.price;
                  const itemDiscount = Math.max(mrp - product.price, 0) * product.quantity;
                  const saleValue = product.price * product.quantity;
                  const isLatest = product.id === latest.id;
                  return (
                    <tr key={isLatest ? `${product.key}-${latest.tick}` : product.key} className={isLatest ? 'bs-row--latest' : undefined}>
                      <td className="bs-col-no">{index + 1}</td>
                      <td>
                        <span className="bs-product-name">{product.name}</span>
                        <span className="bs-product-barcode">SKU: {product.barcode}</span>
                        {product.offerName && <span className="bs-offer-badge">🏷 {product.offerName}</span>}
                      </td>
                      <td>
                        <div className="bs-quantity-controls">
                          <button onClick={() => decreaseCount(product.id)} className="bs-qty-button" aria-label={`Decrease ${product.name}`}>
                            <Minus size={13} />
                          </button>
                          <span className="bs-quantity-text">{product.quantity}</span>
                          <button onClick={() => increaseCount(product.id)} className="bs-qty-button" aria-label={`Increase ${product.name}`}>
                            <Plus size={13} />
                          </button>
                        </div>
                      </td>
                      <td className="bs-right">₹{mrp.toFixed(2)}</td>
                      <td className="bs-right"><span className="bs-chip">₹{itemDiscount.toFixed(2)}</span></td>
                      <td className="bs-right bs-amount">₹{saleValue.toFixed(2)}</td>
                      <td className="bs-col-remove">
                        <button onClick={() => removeItem(product.id)} className="bs-remove-button" aria-label={`Remove ${product.name}`}>
                          <X size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {billLines.length === 0 && <p className="bs-empty-text">Cart is empty.</p>}
          </div>

          {(groupedApplications.length > 0 || visibleReminders.length > 0) && (
            <div className="bs-offers-panel">
              <button
                type="button"
                className="bs-offers-toggle"
                onClick={() => setOffersOpen((o) => !o)}
                aria-expanded={offersOpen}
              >
                <span>
                  Offers
                  {groupedApplications.length > 0 &&
                    ` · ${groupedApplications.length} applied · saved ₹${totalOfferSavings.toFixed(2)}`}
                  {visibleReminders.length > 0 && ` · 💡 ${visibleReminders.length}`}
                </span>
                <span>{offersOpen ? '▲' : '▼'}</span>
              </button>

              {offersOpen && (
                <div className="bs-offers-list">
                  {groupedApplications.map((g) => {
                    const overridden = overriddenOfferIds.includes(g.offer.id);
                    return (
                      <p key={g.offer.id} className={overridden ? 'bs-offer-replaced' : 'bs-offer-applied'}>
                        {overridden
                          ? `↪ ${g.offer.name} replaced by coupon (not combinable)`
                          : `✓ ${g.offer.name}${g.count > 1 ? ` ×${g.count}` : ''}: saved ₹${g.saved.toFixed(2)}${
                              appliedCoupon && g.offer.immuneToCoupon ? ' (coupon stacked on top)' : ''
                            }`}
                      </p>
                    );
                  })}

                  {visibleReminders.map((r) => (
                    <div key={r.id} className="bs-reminder">
                      <span>💡 {r.message}</span>
                      <button
                        onClick={() => setDismissedReminders((p) => new Set(p).add(r.id))}
                        aria-label="Dismiss reminder"
                      >✕</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="bs-extras">
            <div className="bs-extra">
              <span className="bs-extra-label">Coupon Code</span>
              {appliedCoupon ? (
                appliedCoupon.requiresOtp && !appliedCoupon.verified ? (
                  <div className="bs-coupon-row bs-coupon-row--wrap">
                    <span className="bs-coupon-applied-text">
                      "{appliedCoupon.code}" — OTP sent to the customer, verify to apply ₹{totalCouponDiscount.toFixed(2)} off
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Enter OTP"
                      value={otpValue}
                      onChange={(e) => setOtpValue(e.target.value)}
                      className="bs-field"
                      disabled={isVerifyingOtp}
                    />
                    <button className="bs-small-button" onClick={handleVerifyOtp} disabled={isVerifyingOtp}>
                      {isVerifyingOtp ? 'Verifying...' : 'Verify OTP'}
                    </button>
                    <button className="bs-link-button" onClick={handleRemoveCoupon}>Remove</button>
                    {otpError && <p className="bs-error-text">{otpError}</p>}
                  </div>
                ) : (
                  <div className="bs-coupon-applied-row">
                    <span className="bs-coupon-applied-text">
                      "{appliedCoupon.code}" applied — ₹{totalCouponDiscount.toFixed(2)} off
                    </span>
                    <button className="bs-link-button" onClick={handleRemoveCoupon}>Remove</button>
                  </div>
                )
              ) : (
                <div className="bs-coupon-row">
                  <input
                    type="text"
                    placeholder="Enter coupon code"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    className="bs-field"
                    disabled={isApplyingCoupon}
                  />
                  <button
                    className="bs-small-button"
                    onClick={handleApplyCoupon}
                    disabled={isApplyingCoupon || !invoiceNumber}
                  >
                    {isApplyingCoupon ? 'Applying...' : 'Apply'}
                  </button>
                </div>
              )}
              {couponError && <p className="bs-error-text">{couponError}</p>}
            </div>

            <div className="bs-extra">
              <span className="bs-extra-label">Save Cart Value</span>
              <div className="bs-coupon-row">
                <input
                  type="tel"
                  inputMode="numeric"
                  placeholder="Phone number"
                  value={cartPhone}
                  onChange={(e) => setCartPhone(e.target.value)}
                  className="bs-field"
                  disabled={isSavingCart}
                />
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  placeholder="Amount"
                  value={cartAmount}
                  onChange={(e) => setCartAmount(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleSaveCartValue(); }}
                  className="bs-field bs-field--amount"
                  disabled={isSavingCart}
                />
                <button className="bs-small-button" onClick={handleSaveCartValue} disabled={isSavingCart}>
                  {isSavingCart ? 'Saving...' : 'Save'}
                </button>
              </div>
              {cartSaveMsg && (
                <p className={cartSaveMsg.ok ? 'bs-success-text' : 'bs-error-text'}>{cartSaveMsg.text}</p>
              )}
            </div>
          </div>

          <div className="bs-summary">
            <div className="bs-summary-row">
              <label htmlFor="bs-discount">Discount (shared across items)</label>
              <div className="bs-discount-box">
                <input
                  id="bs-discount"
                  type="number"
                  min="0"
                  max={totalAmount}
                  value={discount}
                  onChange={(e) => handleDiscountChange(e.target.value)}
                  className="bs-discount-input"
                />
                <span>₹</span>
              </div>
              <span className="bs-discount-value">- {money(safeDiscount)}</span>
            </div>
            <div className="bs-summary-row">
              <span>Taxable Amount</span>
              <strong>{money(taxableAmount)}</strong>
            </div>
            <div className="bs-summary-row">
              <span>CGST{rateLabel}</span>
              <span>{money(taxAmount / 2)}</span>
            </div>
            <div className="bs-summary-row">
              <span>SGST{rateLabel}</span>
              <span>{money(taxAmount / 2)}</span>
            </div>
            {totalCouponDiscount > 0 && (
              <div className="bs-summary-row bs-summary-row--saving">
                <span>Coupon Discount (included above)</span>
                <span>{money(totalCouponDiscount)}</span>
              </div>
            )}
            {amountPaid > 0 && (
              <div className="bs-summary-row">
                <span>Paid So Far</span>
                <span>₹{amountPaid.toFixed(2)} / ₹{payableAmount.toFixed(2)}</span>
              </div>
            )}
          </div>

          <div className="bs-total">
            <span>Total Amount</span>
            <strong>{money(payableAmount)}</strong>
          </div>

          <div className="bs-bottom-actions">
            {transactionError && <p className="bs-error-text">{transactionError}</p>}
            {postSaleWarning && <p className="bs-error-text bs-post-sale-warning">{postSaleWarning}</p>}
            <div className="bs-action-row">
              <button className="bs-action bs-action--list" onClick={() => setIsQuotationListOpen(true)}>
                <FileText size={18} /> Quotations
              </button>
              <button className="bs-action bs-action--save" onClick={handleSaveQuotation} disabled={!invoiceNumber}>
                <Save size={18} /> Save Quotation
              </button>
              <button
                className="bs-action bs-action--cancel"
                onClick={handleCancelBill}
                disabled={!invoiceNumber || amountPaid > 0 || isSubmittingTransaction}
                title={amountPaid > 0 ? 'Remove the recorded payments first' : 'Cancel this bill'}
              >
                <Trash2 size={18} /> Cancel
              </button>
            </div>
            {/* Offers and reminders never disable this button */}
            <button
              className="bs-pay-button"
              onClick={() => setIsPaymentWindowOpen(true)}
              disabled={paymentBlocked}
            >
              <CreditCard size={20} /> Collect Payment (F5)
            </button>
          </div>
        </div>
      </div>

      {isCustomerWindowOpen && (
          <AddCustomer onClose={() => setIsCustomerWindowOpen(false)} onCustomerAdded={handleCustomerAdded} />
        )}

      {isQuotationListOpen && (
          <Quotation onClose={() => setIsQuotationListOpen(false)} onLoadQuotation={handleLoadQuotation} />
        )}

      {isPaymentWindowOpen && (
        <Payment
          invoiceNumber={invoiceNumber}
          payableAmount={payableAmount}
          walletBalance={Number(selectedCustomer?.currentBalance ?? selectedCustomer?.walletValue ?? 0)}
          customerPhone={selectedCustomer?.mobileNumber ?? selectedCustomer?.phoneNumber}
          existingPayments={currentPayments}
          onUpdatePayments={handleUpdatePayments}
          onComplete={handlePaymentComplete}
          onClose={() => {
            setIsPaymentWindowOpen(false);
            focusSearchInput();
          }}
          isSubmitting={isSubmittingTransaction}
        />
      )}

      {completedInvoice && (
        <InvoiceBill invoice={completedInvoice} onClose={handleCloseReceipt} />
      )}

    </aside>
  );
}

export default BillingSection;