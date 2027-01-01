// offerEngine.js
// Pure helpers. Nothing here may ever block billing: the safe* wrappers
// fall back to plain cart lines if anything goes wrong.

const FLAT = 1, PERCENT = 2, BXGY = 3, BUNDLE = 4, FIXED = 5, COSTPLUS = 6;

// How the discount is spread across units: 'highest' | 'equal' | 'proportional'
const SPLIT_MODE = { [FLAT]: 'highest', [PERCENT]: 'highest', [BUNDLE]: 'equal' };

const unitPrice = (item) => Number(item.originalPrice ?? item.price) || 0;
const sum = (units) => units.reduce((t, u) => t + u.price, 0);

// Only offers that are switched on and inside their dates count.
// The API sends dates in IST without a time zone, so it is added here.
const istTime = (date) => new Date(`${date}+05:30`).getTime();
const isLive = (o, now = Date.now()) =>
  o.isActive !== false &&
  (!o.validFrom || istTime(o.validFrom) <= now) &&
  (!o.validTill || istTime(o.validTill) >= now);
const liveOnly = (offers) => (offers ?? []).filter((o) => isLive(o));

// Which pool a slot draws from:
//   normal slot -> its sub-category id
//   group slot  -> that custom group (a slot's subCategoryId is IGNORED when isGroup is true,
//                  otherwise every product in the sub-category would match)
const slotKey = (s) => (s.isGroup ? `g:${s.tempGroupId}` : s.subCategoryId);

// ── pool: one "unit" per physical piece, filed under its sub-category AND under
//    every custom group its barcode belongs to (item.groupIds). The same unit object
//    sits in every pool it belongs to, so using it through one slot marks it used everywhere. ──
const buildPool = (cart) => {
  const pool = {};
  cart.forEach((item) => {
    const sc = item.subCategoryId ?? item.SubCategoryId;
    const groupIds = item.groupIds ?? [];
    for (let i = 0; i < item.quantity; i++) {
      const unit = { item, price: unitPrice(item), used: false };
      if (sc != null) (pool[sc] ??= []).push(unit);
      groupIds.forEach((g) => (pool[`g:${g}`] ??= []).push(unit));
      (pool.__all ??= []).push(unit);
    }
  });
  return pool;
};

const free = (pool, key) => (pool[key] ?? []).filter((u) => !u.used);

const takeSlots = (slots, pool, order) => {
  const units = [], missing = [];
  const taken = new Set(); // a unit can only fill one slot of the same offer
  (slots ?? []).forEach((s) => {
    const avail = free(pool, slotKey(s))
      .filter((u) => !taken.has(u))
      .sort((a, b) => (order === 'desc' ? b.price - a.price : a.price - b.price));
    if (avail.length >= s.qty) {
      const pick = avail.slice(0, s.qty);
      pick.forEach((u) => taken.add(u));
      units.push(...pick);
    } else {
      missing.push({ ...s, short: s.qty - avail.length });
    }
  });
  return { units, missing };
};

// Map(unit -> discount). Never discounts a unit below 0.
const distribute = (units, total, mode) => {
  const disc = new Map(units.map((u) => [u, 0]));
  let left = Math.min(total, sum(units));

  if (mode === 'highest') {
    [...units].sort((a, b) => b.price - a.price).forEach((u) => {
      const d = Math.min(u.price, left);
      disc.set(u, d);
      left -= d;
    });
  } else if (mode === 'equal') {
    let pending = [...units];
    while (left > 0.005 && pending.length) {
      const share = left / pending.length;
      const next = [];
      pending.forEach((u) => {
        const room = u.price - disc.get(u);
        const d = Math.min(share, room);
        disc.set(u, disc.get(u) + d);
        left -= d;
        if (room - d > 0.005) next.push(u);
      });
      pending = next;
    }
  } else {
    const base = sum(units);
    units.forEach((u) => disc.set(u, base ? (u.price / base) * left : 0));
  }
  return disc;
};

const computeDiscount = (offer, buyUnits, getUnits) => {
  const B = sum(buyUnits);
  switch (offer.offerTypeId) {
    case FLAT:
      return distribute(buyUnits, offer.flatAmount || 0, SPLIT_MODE[FLAT]);
    case PERCENT:
      return distribute(buyUnits, (B * (offer.discountPercentage || 0)) / 100, SPLIT_MODE[PERCENT]);
    case BUNDLE:
      return distribute(buyUnits, Math.max(B - (offer.comboPrice || 0), 0), SPLIT_MODE[BUNDLE]);
    case BXGY: // GET units become free
      return new Map(getUnits.map((u) => [u, u.price]));
    default:
      return new Map();
  }
};

// Fixed price: EVERY eligible piece costing more than the target drops to it.
// A piece from any one row is enough, and a price is never raised.
const tryFixed = (offer, pool) => {
  const target = Number(offer.comboPrice);
  if (!(target > 0)) return null;

  const eligible = new Set((offer.buySlots ?? []).flatMap((s) => free(pool, slotKey(s))));
  const buyUnits = [...eligible].filter((u) => u.price > target);
  if (!buyUnits.length) return null;

  const disc = new Map(buyUnits.map((u) => [u, u.price - target]));
  const discount = [...disc.values()].reduce((t, d) => t + d, 0);
  return { offer, buyUnits, getUnits: [], disc, discount };
};

// Cost plus: the API sends the selling price (purchase price + profit) for each barcode
// in offer.costPlusPrices. The rest of the MRP is the discount.
const barcodeOf = (item) => String(item.barcode ?? item.Barcode ?? '').trim().toLowerCase();

const costPlusPrice = (offer, item) => {
  const code = barcodeOf(item);
  const row = (offer.costPlusPrices ?? []).find((p) => String(p.barcode).trim().toLowerCase() === code);
  return Number(row?.price) || 0; // 0 = no price known, so no discount
};

const matchesSlot = (item, s) => {
  const sc = item.subCategoryId ?? item.SubCategoryId;
  return s.isGroup ? (item.groupIds ?? []).includes(s.tempGroupId) : sc != null && s.subCategoryId === sc;
};

// A barcode that is in any other live offer (BUY or GET) never gets cost plus
const hasOtherOffer = (item, liveOffers) =>
  liveOffers.some(
    (o) =>
      o.offerTypeId !== COSTPLUS &&
      [...(o.buySlots ?? []), ...(o.getSlots ?? [])].some((s) => matchesSlot(item, s))
  );

const tryCostPlus = (offer, pool, offers) => {
  const eligible = new Set((offer.buySlots ?? []).flatMap((s) => free(pool, slotKey(s))));
  const disc = new Map();
  eligible.forEach((u) => {
    const target = costPlusPrice(offer, u.item);
    // a price is never raised
    if (target > 0 && u.price > target && !hasOtherOffer(u.item, offers)) disc.set(u, u.price - target);
  });
  if (!disc.size) return null;

  const discount = [...disc.values()].reduce((t, d) => t + d, 0);
  return { offer, buyUnits: [...disc.keys()], getUnits: [], disc, discount };
};

const tryOffer = (offer, pool, offers) => {
  if (offer.offerTypeId === FIXED) return tryFixed(offer, pool);
  if (offer.offerTypeId === COSTPLUS) return tryCostPlus(offer, pool, offers);

  const buy = takeSlots(offer.buySlots, pool, 'desc');
  if (buy.missing.length) return null;

  let getUnits = [];
  if (offer.offerTypeId === BXGY) {
    buy.units.forEach((u) => (u.used = true)); // GET must not overlap BUY
    const get = takeSlots(offer.getSlots, pool, 'asc');
    buy.units.forEach((u) => (u.used = false));
    if (get.missing.length) return null;
    getUnits = get.units;
  }

  const disc = computeDiscount(offer, buy.units, getUnits);
  const discount = [...disc.values()].reduce((t, d) => t + d, 0);
  return { offer, buyUnits: buy.units, getUnits, disc, discount };
};

// ── friendly reminders (informational only) ──
const describeBenefit = (o) => {
  switch (o.offerTypeId) {
    case FLAT:    return `₹${o.flatAmount} off`;
    case PERCENT: return `${o.discountPercentage}% off`;
    case BXGY:    return 'the GET item(s) free';
    case BUNDLE:  return `the bundle at ₹${o.comboPrice}`;
    default:      return 'a discount';
  }
};

// For a group slot the API puts the group's name in subCategoryName.
const fmtMissing = (missing) =>
  missing.map((m) => `${m.short} more ${m.subCategoryName ?? 'item'}`).join(', ');

const buildReminders = (offers, pool) => {
  const reminders = [];
  offers.forEach((o) => {
    if (o.offerTypeId === FIXED || o.offerTypeId === COSTPLUS) return; // single pieces, nothing to add
    const slots = [...(o.buySlots ?? []), ...(o.getSlots ?? [])];
    if (!slots.some((s) => free(pool, slotKey(s)).length > 0)) return;

    const buy = takeSlots(o.buySlots, pool, 'desc');
    let phase = null, missing = [];

    if (buy.missing.length) {
      phase = 'buy';
      missing = buy.missing;
    } else if (o.offerTypeId === BXGY) {
      buy.units.forEach((u) => (u.used = true));
      const get = takeSlots(o.getSlots, pool, 'asc');
      buy.units.forEach((u) => (u.used = false));
      if (get.missing.length) { phase = 'get'; missing = get.missing; }
    }
    if (!phase) return;

    reminders.push({
      id: `${o.id}-${phase}-${missing.map((m) => `${slotKey(m)}:${m.short}`).join(',')}`,
      offer: o,
      phase,
      missing,
      message:
        phase === 'get'
          ? `"${o.name}": customer has the BUY items but not the GET item. Ask if they want to add ${fmtMissing(missing)} to get ${describeBenefit(o)}.`
          : `"${o.name}": ask the customer to add ${fmtMissing(missing)} to get ${describeBenefit(o)}.`,
    });
  });
  return reminders;
};

// ── main evaluation ──
export const evaluateOffers = (cart, allOffers) => {
  const offers = liveOnly(allOffers);
  const pool = buildPool(cart);
  const applications = [];

  // Greedy: keep committing whichever application saves the most
  for (let guard = 0; guard < 200; guard++) {
    let best = null;
    offers.forEach((o) => {
      const app = tryOffer(o, pool, offers);
      if (app && app.discount > 0 && (!best || app.discount > best.discount)) best = app;
    });
    if (!best) break;
    [...best.buyUnits, ...best.getUnits].forEach((u) => (u.used = true));
    applications.push(best);
  }

  return { applications, reminders: buildReminders(offers, pool), pool };
};

// Each application becomes its own set of bill lines (same barcode can repeat)
export const buildBillLines = (cart, offers) => {
  const { applications, pool } = evaluateOffers(cart, offers);
  const lines = [];

  applications.forEach((app, n) => {
    const groups = new Map();
    const add = (units, role) =>
      units.forEach((u) => {
        const k = `${u.item.id}-${role}`;
        const g = groups.get(k) ?? { item: u.item, role, qty: 0, gross: 0, off: 0 };
        g.qty += 1;
        g.gross += u.price;
        g.off += app.disc.get(u) ?? 0;
        groups.set(k, g);
      });
    add(app.buyUnits, 'buy');
    add(app.getUnits, 'get');

    groups.forEach(({ item, role, qty, gross, off }) => {
      lines.push({
        ...item,
        key: `${item.id}-o${app.offer.id}-${n}-${role}`,
        quantity: qty,
        price: Math.max(gross - off, 0) / qty,
        offerId: app.offer.id,
        offerName: app.offer.name,
        offerTypeId: app.offer.offerTypeId,
        immuneToCoupon: app.offer.immuneToCoupon === true,
      });
    });
  });

  // Units not consumed by any offer: plain lines
  const plain = new Map();
  (pool.__all ?? []).filter((u) => !u.used).forEach((u) => {
    const g = plain.get(u.item.id) ?? { item: u.item, qty: 0 };
    g.qty += 1;
    plain.set(u.item.id, g);
  });
  plain.forEach(({ item, qty }) =>
    lines.push({ ...item, key: `${item.id}-plain`, quantity: qty, price: unitPrice(item), offerId: null })
  );

  return lines;
};

export const safeBuildBillLines = (cart, offers) => {
  try {
    return buildBillLines(cart, offers);
  } catch (e) {
    console.error('Offer engine failed, billing plain lines', e);
    return cart.map((i) => ({ ...i, key: `${i.id}-plain`, price: unitPrice(i), offerId: null }));
  }
};

export const safeEvaluate = (cart, offers) => {
  try {
    const { applications, reminders } = evaluateOffers(cart, offers);
    return { applications, reminders };
  } catch (e) {
    console.error('Offer evaluation failed', e);
    return { applications: [], reminders: [] };
  }
};

// ── coupon ──
//  immuneToCoupon = true  -> coupon STACKS on the offer price
//  immuneToCoupon = false -> regular path: reprice from MRP, offer discount dropped
//  plain line             -> regular path
//  cost plus line         -> coupon is NOT applied, so the profit is always kept
export const applyCoupon = (lines, coupon) => {
  if (!coupon) return { lines, overriddenOfferIds: [] };

  const pct  = Number(coupon.raw?.discountPercentage ?? coupon.raw?.DiscountPercentage) || 0;
  const flat = Number(coupon.raw?.discountAmount ?? coupon.raw?.DiscountAmount) || 0;

  const baseOf = (l) => {
    const mrp = Number(l.mrp) || l.originalPrice || l.price;
    return l.offerId != null && l.immuneToCoupon === true ? l.price : mrp;
  };

  const isCostPlus = (l) => l.offerId != null && l.offerTypeId === COSTPLUS;
  const totalBase = lines.reduce((s, l) => (isCostPlus(l) ? s : s + baseOf(l) * l.quantity), 0);
  const overridden = new Set();

  const out = lines.map((l) => {
    if (isCostPlus(l)) return { ...l, couponOff: 0 };
    const base = baseOf(l);
    let off = 0; // per unit
    if (pct > 0) off = base * (pct / 100);
    else if (flat > 0 && totalBase > 0) off = (flat * ((base * l.quantity) / totalBase)) / l.quantity;

    off = Math.min(off, base);
    if (l.offerId != null && !l.immuneToCoupon) overridden.add(l.offerId);
    return { ...l, price: Math.max(base - off, 0), couponOff: off };
  });

  return { lines: out, overriddenOfferIds: [...overridden] };
};

// Search dropdown tag: which live offers include this product?
// A group slot counts only if the product's barcode is in that group (product.groupIds);
// a normal slot counts by sub-category.
export const offersForProduct = (product, offers) => {
  const sc = product.subCategoryId ?? product.SubCategoryId;
  const groupIds = product.groupIds ?? [];
  if (sc == null && groupIds.length === 0) return [];
  const live = liveOnly(offers);
  const blocked = hasOtherOffer(product, live);
  return live.filter(
    (o) =>
      [...(o.buySlots ?? []), ...(o.getSlots ?? [])].some((s) => matchesSlot(product, s)) &&
      (o.offerTypeId !== COSTPLUS || (!blocked && costPlusPrice(o, product) > 0))
  );
};