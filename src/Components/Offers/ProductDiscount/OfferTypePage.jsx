import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Plus, Trash2, Power, Layers, Search, X, Check } from 'lucide-react'

// Change this if your API lives on a different base URL
const API = 'https://gripstyleapi.runasp.net/api/MOffer'
const GROUP_API = 'https://gripstyleapi.runasp.net/api/MTempGroup'
const RACK_API = 'https://gripstyleapi.runasp.net/api/Rack'
const MAX_SLOTS = 10
const MAX_GROUP_BARCODES = 500

// Offer type ids match the ones seeded in the backend (1 flat, 2 percent, 3 bxgy, 4 bundle, 5 fixed price, 6 cost plus)
export const OFFER_TYPES = {
  flat: {
    typeId: 1,
    title: 'Flat Off',
    blurb: 'A fixed amount off for the sub-categories you choose.',
    reward: 'flat',
    hasGet: false,
    base: '#2F7E72',
    deep: '#215C54',
  },
  percent: {
    typeId: 2,
    title: 'Percentage Off',
    blurb: 'A percentage off for the sub-categories you choose.',
    reward: 'percent',
    hasGet: false,
    base: '#C0503C',
    deep: '#8F392B',
  },
  bxgy: {
    typeId: 3,
    title: 'Buy X Get Y',
    blurb: 'Buy from one set of sub-categories, get another set free or discounted.',
    reward: 'getReward',
    hasGet: true,
    base: '#5B4A8A',
    deep: '#413267',
  },
  bundle: {
    typeId: 4,
    title: 'Bundle Price',
    blurb: 'A set of sub-categories sold together at one price.',
    reward: 'combo',
    hasGet: false,
    base: '#2E6DA4',
    deep: '#204E78',
  },
  fixed: {
    typeId: 5,
    title: 'Fixed Price',
    blurb: 'Every eligible item drops to one price, e.g. ₹699, ₹799 and ₹899 all at ₹499.',
    reward: 'fixed',
    hasGet: false,
    hideQty: true,
    base: '#9A6212',
    deep: '#70470C',
  },
  costplus: {
    typeId: 6,
    title: 'Cost Plus',
    blurb: 'Sell at purchase price plus a set amount. The rest of the MRP is the discount.',
    reward: 'costplus',
    hasGet: false,
    hideQty: true,
    base: '#3F6B35',
    deep: '#2C4C25',
  },
}

async function request(url, options) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    let msg = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (body?.message) msg = body.message
      else if (body?.title) msg = body.title
    } catch {
      /* keep default message */
    }
    throw new Error(msg)
  }
  if (res.status === 204) return null
  return res.json()
}

// A slot is either a plain sub-category, or (isGroup) a custom group of hand-picked barcodes
// that all belong to the chosen sub-category. For a group slot the picked barcodes are what count;
// the group itself is only created in the backend when the offer is saved.
const emptySlot = () => ({ categoryId: '', subCategoryId: '', qty: 1, isGroup: false, barcodes: [] })

// ---------------- custom group barcode picker ----------------
// Always limited to the category + sub-category chosen in the slot row.
// Barcodes can be ticked from the list, or scanned / typed: the API looks the barcode up,
// returns its category and sub-category, and it is added to the group.

function CustomGroupPicker({ categoryId, subCategoryId, scopeLabel, initial, onConfirm, onCancel }) {
  const [search, setSearch] = useState('')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [note, setNote] = useState(null) // { text, kind: 'ok' | 'warn' }
  const [selected, setSelected] = useState(() => new Set(initial))
  const [code, setCode] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanned, setScanned] = useState([]) // products added by typing or scanning a barcode

  const say = (text, kind = 'warn') => setNote(text ? { text, kind } : null)

  const buildParams = useCallback(() => {
    const p = new URLSearchParams()
    if (categoryId) p.set('categoryId', categoryId)
    if (subCategoryId) p.set('subCategoryId', subCategoryId)
    if (search.trim()) p.set('search', search.trim())
    return p
  }, [categoryId, subCategoryId, search])

  // Debounced fetch of the products shown in the list
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setErr('')
    const t = setTimeout(async () => {
      try {
        const p = buildParams()
        p.set('take', '200')
        const list = await request(`${GROUP_API}/products?${p.toString()}`)
        if (!cancelled) setItems(list)
      } catch (e) {
        if (!cancelled) setErr(e.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [buildParams])

  const toggle = (barcode) => {
    say('')
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(barcode)) {
        next.delete(barcode)
      } else {
        if (next.size >= MAX_GROUP_BARCODES) {
          say(`A group can hold at most ${MAX_GROUP_BARCODES} barcodes`)
          return prev
        }
        next.add(barcode)
      }
      return next
    })
  }

  // Type or scan a barcode: the API returns its category and sub-category, and it is added to the group
  const scan = async () => {
    const barcode = code.trim()
    if (!barcode || scanning) return
    setErr('')
    say('')
    setScanning(true)
    try {
      const p = await request(`${GROUP_API}/products/lookup?barcode=${encodeURIComponent(barcode)}`)
      if (subCategoryId && String(p.subCategoryId) !== String(subCategoryId)) {
        setErr(`${p.barcode} belongs to ${p.categoryName} / ${p.subCategoryName}, not to ${scopeLabel}`)
      } else if (selected.has(p.barcode)) {
        say(`${p.barcode} is already in the group`)
      } else if (selected.size >= MAX_GROUP_BARCODES) {
        say(`A group can hold at most ${MAX_GROUP_BARCODES} barcodes`)
      } else {
        setSelected((prev) => new Set(prev).add(p.barcode))
        setScanned((prev) => (prev.some((x) => x.barcode === p.barcode) ? prev : [p, ...prev]))
        say(`Added ${p.barcode} · ${p.subCategoryName} · ${p.categoryName}`, 'ok')
        setCode('')
      }
    } catch (e) {
      setErr(e.message)
    } finally {
      setScanning(false)
    }
  }

  // "Select all" asks the API for every barcode that fits the current filters
  const selectAllMatching = async () => {
    setErr('')
    say('')
    try {
      const res = await request(`${GROUP_API}/products/barcodes?${buildParams().toString()}`)
      setSelected((prev) => {
        const next = new Set(prev)
        let hitLimit = false
        for (const b of res.barcodes) {
          if (next.size >= MAX_GROUP_BARCODES) {
            hitLimit = true
            break
          }
          next.add(b)
        }
        if (hitLimit || res.truncated) say(`Stopped at the ${MAX_GROUP_BARCODES}-barcode limit`)
        return next
      })
    } catch (e) {
      setErr(e.message)
    }
  }

  // Scanned products stay on top, even when the search box hides them from the list
  const rows = [...scanned.filter((s) => !items.some((i) => i.barcode === s.barcode)), ...items]

  // Scanners send Enter after the barcode. Inside this form that would save the whole offer.
  const noSubmit = (e, action) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (action) action()
  }

  return (
    <div className="of-picker">
      <div className="of-picker__head">
        <strong>Custom group · {scopeLabel}</strong>
        <button type="button" className="of-icon-btn of-icon-btn--sm" onClick={onCancel} aria-label="Close">
          <X size={15} />
        </button>
      </div>

      <p className="of-hint" style={{ margin: '0 0 8px' }}>
        Scan or type a barcode to add it, or tick barcodes from the list. The group name is created
        automatically when you save the offer.
      </p>

      <div className="of-scan">
        <input
          className="of-input"
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => noSubmit(e, scan)}
          placeholder="Scan or type barcode, then press Enter"
          aria-label="Barcode to add"
          autoComplete="off"
        />
        <button type="button" className="of-solid-btn" onClick={scan} disabled={scanning || !code.trim()}>
          {scanning ? 'Checking…' : 'Add'}
        </button>
      </div>

      <div className="of-search">
        <Search size={15} />
        <input
          className="of-input"
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => noSubmit(e)}
          placeholder="Search the list"
        />
      </div>

      <div className="of-picker__bar">
        <span>
          <strong>{selected.size}</strong> selected
        </span>
        <span className="of-picker__bar-actions">
          <button type="button" className="of-link-btn" onClick={selectAllMatching}>
            Select all{search.trim() ? ' matching' : ''}
          </button>
          <button
            type="button"
            className="of-link-btn"
            onClick={() => {
              setSelected(new Set())
              say('')
            }}
            disabled={selected.size === 0}
          >
            Clear
          </button>
        </span>
      </div>

      {err && <p className="of-msg of-msg--error">{err}</p>}
      {note && <p className={`of-msg of-msg--${note.kind}`}>{note.text}</p>}

      <div className="of-picker__list">
        {loading && rows.length === 0 && <p className="of-hint">Loading…</p>}
        {!loading && rows.length === 0 && !err && (
          <p className="of-hint">No products found in this sub-category.</p>
        )}
        {rows.map((p) => (
          <label key={p.barcode} className={`of-prod ${selected.has(p.barcode) ? 'is-on' : ''}`}>
            <input
              type="checkbox"
              checked={selected.has(p.barcode)}
              onChange={() => toggle(p.barcode)}
            />
            <span className="of-prod__code">{p.barcode}</span>
            <span className="of-prod__meta">
              {p.subCategoryName} · {p.categoryName}
            </span>
          </label>
        ))}
      </div>

      <div className="of-picker__foot">
        <button type="button" className="of-ghost-btn" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="of-solid-btn"
          disabled={selected.size === 0}
          onClick={() => onConfirm(Array.from(selected))}
        >
          Create group with {selected.size} barcode{selected.size === 1 ? '' : 's'}
        </button>
      </div>
    </div>
  )
}

// ---------------- offers running on each barcode ----------------
// Same rule as the backend: a group slot matches by group, any other slot by sub-category.

async function loadOfferedBarcodes() {
  const [offers, products] = await Promise.all([
    request(`${API}?onlyLive=true`),
    request(`${API}/product-memberships`),
  ])
  const result = new Map() // barcode -> names of the live offers it is in
  for (const p of products) {
    const names = offers
      .filter((o) =>
        [...o.buySlots, ...o.getSlots].some((s) =>
          s.isGroup ? p.groupIds.includes(s.tempGroupId) : s.subCategoryId === p.subCategoryId
        )
      )
      .map((o) => o.name)
    if (names.length) result.set(p.barcode, names)
  }
  return result
}

// ---------------- OTP unlock for purchase prices ----------------

let rackToken = '' // kept while the page is open, so the OTP is asked only once

function PriceUnlock({ onUnlock }) {
  const [users, setUsers] = useState(null) // null until the person asks to see prices
  const [userId, setUserId] = useState('')
  const [otp, setOtp] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const run = async (action) => {
    setBusy(true)
    setErr('')
    try {
      await action()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const post = (path, body) => request(`${RACK_API}/${path}`, { method: 'POST', body: JSON.stringify(body) })

  const open = () => run(async () => setUsers(await request(`${RACK_API}/LoginUsers`)))
  const send = () =>
    run(async () => {
      await post('SendOtp', { userId: Number(userId) })
      setSent(true)
    })
  const verify = () =>
    run(async () => {
      const res = await post('VerifyOtp', { userId: Number(userId), otpVal: Number(otp) })
      rackToken = res.token
      onUnlock()
    })

  if (!users) {
    return (
      <>
        <button type="button" className="of-link-btn" onClick={open} disabled={busy}>
          Show purchase prices
        </button>
        {err && <p className="of-msg of-msg--error">{err}</p>}
      </>
    )
  }

  return (
    <>
      <div className="of-scan">
        <select
          className="of-input"
          value={userId}
          onChange={(e) => {
            setUserId(e.target.value)
            setSent(false)
          }}
          aria-label="User"
        >
          <option value="">Who are you?</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name || `User ${u.id}`}
            </option>
          ))}
        </select>
        <button type="button" className="of-solid-btn" onClick={send} disabled={busy || !userId}>
          {sent ? 'Resend' : 'Send OTP'}
        </button>
      </div>
      {sent && (
        <div className="of-scan">
          <input
            className="of-input"
            inputMode="numeric"
            value={otp}
            onChange={(e) => setOtp(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              verify()
            }}
            placeholder="Enter OTP"
            aria-label="OTP"
          />
          <button type="button" className="of-solid-btn" onClick={verify} disabled={busy || !otp}>
            Verify
          </button>
        </div>
      )}
      {err && <p className="of-msg of-msg--error">{err}</p>}
    </>
  )
}

// ---------------- rack barcode picker ----------------
// Pick a rack, then tick barcodes on it. Switching racks keeps the ticks, so one group can
// take barcodes from several racks, and they may belong to different sub-categories.

function RackGroupPicker({ initial, initialRackId, confirmLabel = 'Create group with', onConfirm, onCancel }) {
  const [racks, setRacks] = useState([])
  const [rackId, setRackId] = useState(initialRackId || '')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [err, setErr] = useState('')
  const [selected, setSelected] = useState(() => new Set(initial))
  const [offered, setOffered] = useState(null) // null while loading
  const [offerFilter, setOfferFilter] = useState('all') // all | with | without
  const [unlocked, setUnlocked] = useState(Boolean(rackToken))
  const [prices, setPrices] = useState(new Map())

  useEffect(() => {
    loadOfferedBarcodes()
      .then(setOffered)
      .catch((e) => setErr(`Could not check running offers: ${e.message}`))
  }, [])

  useEffect(() => {
    let cancelled = false
    setPrices(new Map())
    if (rackId && unlocked) {
      request(`${RACK_API}/PurchasePrices?rackId=${rackId}`, {
        headers: { 'X-Rack-Token': rackToken },
      })
        .then((list) => {
          if (!cancelled) setPrices(new Map(list.map((p) => [p.barcode, p.purchasePrice])))
        })
        .catch((e) => {
          if (cancelled) return
          // most likely the 60-minute session ran out: ask for the OTP again
          rackToken = ''
          setUnlocked(false)
          setErr(e.message)
        })
    }
    return () => {
      cancelled = true
    }
  }, [rackId, unlocked])

  useEffect(() => {
    request(`${RACK_API}/ActiveRacks`)
      .then(setRacks)
      .catch((e) => setErr(e.message))
  }, [])

  useEffect(() => {
    let cancelled = false
    setItems([])
    setErr('')
    setLoading(Boolean(rackId))
    if (rackId) {
      request(`${RACK_API}/Scan?rackId=${rackId}`)
        .then((res) => {
          if (!cancelled) setItems([...new Map(res.items.map((p) => [p.barcode, p])).values()])
        })
        .catch((e) => !cancelled && setErr(e.message))
        .finally(() => !cancelled && setLoading(false))
    }
    return () => {
      cancelled = true
    }
  }, [rackId])

  const term = search.trim().toLowerCase()
  const rows = items.filter(
    (p) =>
      [p.barcode, p.productName, p.size, p.colour].some((v) => String(v || '').toLowerCase().includes(term)) &&
      (offerFilter === 'all' || !offered || offered.has(p.barcode) === (offerFilter === 'with'))
  )

  const toggle = (barcode) => {
    setErr('')
    const next = new Set(selected)
    if (next.has(barcode)) next.delete(barcode)
    else if (next.size >= MAX_GROUP_BARCODES) return setErr(`A group can hold at most ${MAX_GROUP_BARCODES} barcodes`)
    else next.add(barcode)
    setSelected(next)
  }

  const selectAll = () => {
    const all = [...new Set([...selected, ...rows.map((p) => p.barcode)])]
    setErr(all.length > MAX_GROUP_BARCODES ? `Stopped at the ${MAX_GROUP_BARCODES}-barcode limit` : '')
    setSelected(new Set(all.slice(0, MAX_GROUP_BARCODES)))
  }

  // Enter must not save the whole offer
  const noSubmit = (e) => e.key === 'Enter' && e.preventDefault()

  return (
    <div className="of-picker">
      <div className="of-picker__head">
        <strong>Custom group from a rack</strong>
        <button type="button" className="of-icon-btn of-icon-btn--sm" onClick={onCancel} aria-label="Close">
          <X size={15} />
        </button>
      </div>

      <div className="of-scan">
        <select className="of-input" value={rackId} onChange={(e) => setRackId(e.target.value)} aria-label="Rack">
          <option value="">Choose a rack…</option>
          {racks.map((r) => (
            <option key={r.id} value={r.id}>
              {r.rackCode}
              {r.rackName ? ` · ${r.rackName}` : ''}
            </option>
          ))}
        </select>
      </div>

      <div className="of-search">
        <Search size={15} />
        <input
          className="of-input"
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={noSubmit}
          placeholder="Search this rack"
        />
      </div>

      {offered && (
        <div className="of-radios" role="group" aria-label="Filter by offer">
          {[
            ['all', 'All'],
            ['with', 'Offer running'],
            ['without', 'No offer'],
          ].map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={`of-radio ${offerFilter === val ? 'is-on' : ''}`}
              onClick={() => setOfferFilter(val)}
              aria-pressed={offerFilter === val}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {!unlocked && <PriceUnlock onUnlock={() => { setErr(''); setUnlocked(true) }} />}

      <div className="of-picker__bar">
        <span>
          <strong>{selected.size}</strong> selected
        </span>
        <span className="of-picker__bar-actions">
          <button type="button" className="of-link-btn" onClick={selectAll} disabled={rows.length === 0}>
            Select all{term || offerFilter !== 'all' ? ' matching' : ''}
          </button>
          <button
            type="button"
            className="of-link-btn"
            onClick={() => setSelected(new Set())}
            disabled={selected.size === 0}
          >
            Clear
          </button>
        </span>
      </div>

      {err && <p className="of-msg of-msg--error">{err}</p>}

      <div className="of-picker__list">
        {!rackId && <p className="of-hint">Choose a rack to see its barcodes.</p>}
        {loading && <p className="of-hint">Loading…</p>}
        {rackId && !loading && rows.length === 0 && !err && <p className="of-hint">No barcodes found on this rack.</p>}
        {rows.map((p) => (
          <label key={p.barcode} className={`of-prod ${selected.has(p.barcode) ? 'is-on' : ''}`}>
            <input type="checkbox" checked={selected.has(p.barcode)} onChange={() => toggle(p.barcode)} />
            <span className="of-prod__code">{p.barcode}</span>
            <span className="of-prod__meta">
              {[
                p.productName,
                p.size,
                p.colour,
                `MRP ₹${p.mrp}`,
                unlocked && prices.has(p.barcode) && `Purchase ${prices.get(p.barcode) != null ? `₹${prices.get(p.barcode)}` : '—'}`,
                `${p.rackQuantity} on rack`,
              ]
                .filter(Boolean)
                .join(' · ')}
              {offered?.has(p.barcode) && (
                <span className="of-prod__offer">
                  <Check size={13} strokeWidth={3} /> {offered.get(p.barcode).join(', ')}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>

      <div className="of-picker__foot">
        <button type="button" className="of-ghost-btn" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="of-solid-btn"
          disabled={selected.size === 0}
          onClick={() => onConfirm(Array.from(selected), rackId)}
        >
          {confirmLabel} {selected.size} barcode{selected.size === 1 ? '' : 's'}
        </button>
      </div>
    </div>
  )
}

// ---------------- whole rack picker ----------------
// Tick one or more rack codes: every barcode on those racks goes into ONE custom group.

function WholeRackPicker({ confirmLabel = 'Create group from', onConfirm, onCancel }) {
  const [racks, setRacks] = useState([])
  const [picked, setPicked] = useState(() => new Set())
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const open = useRef(true) // false once closed, so a late reply cannot add anything

  useEffect(() => {
    open.current = true
    request(`${RACK_API}/ActiveRacks`)
      .then(setRacks)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false))
    return () => {
      open.current = false
    }
  }, [])

  const term = search.trim().toLowerCase()
  const rows = racks.filter((r) => `${r.rackCode} ${r.rackName || ''}`.toLowerCase().includes(term))

  const toggle = (id) => {
    setErr('')
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const confirm = async () => {
    setBusy(true)
    setErr('')
    try {
      const chosen = racks.filter((r) => picked.has(r.id))
      // if any rack fails to load, nothing is added, so no rack is silently left out
      const results = await Promise.all(chosen.map((r) => request(`${RACK_API}/Scan?rackId=${r.id}`)))
      if (!open.current) return
      const barcodes = [...new Set(results.flatMap((res) => res.items.map((p) => p.barcode)).filter(Boolean))]

      if (barcodes.length === 0) return setErr('There are no barcodes on the selected racks')
      if (barcodes.length > MAX_GROUP_BARCODES) {
        return setErr(
          `The selected racks have ${barcodes.length} barcodes. A group can hold at most ${MAX_GROUP_BARCODES}, so pick fewer racks.`
        )
      }
      onConfirm(
        barcodes,
        chosen.map((r) => r.rackCode)
      )
    } catch (e) {
      if (open.current) setErr(e.message)
    } finally {
      if (open.current) setBusy(false)
    }
  }

  return (
    <div className="of-picker">
      <div className="of-picker__head">
        <strong>Whole racks</strong>
        <button type="button" className="of-icon-btn of-icon-btn--sm" onClick={onCancel} aria-label="Close">
          <X size={15} />
        </button>
      </div>

      <div className="of-search">
        <Search size={15} />
        <input
          className="of-input"
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          placeholder="Search rack code"
        />
      </div>

      <div className="of-picker__bar">
        <span>
          <strong>{picked.size}</strong> rack{picked.size === 1 ? '' : 's'} selected
        </span>
        <span className="of-picker__bar-actions">
          <button
            type="button"
            className="of-link-btn"
            onClick={() => setPicked(new Set([...picked, ...rows.map((r) => r.id)]))}
            disabled={busy || rows.length === 0}
          >
            Select all{term ? ' matching' : ''}
          </button>
          <button
            type="button"
            className="of-link-btn"
            onClick={() => {
              setPicked(new Set())
              setErr('')
            }}
            disabled={busy || picked.size === 0}
          >
            Clear
          </button>
        </span>
      </div>

      {err && <p className="of-msg of-msg--error">{err}</p>}

      <div className="of-picker__list">
        {loading && <p className="of-hint">Loading…</p>}
        {!loading && rows.length === 0 && !err && <p className="of-hint">No racks found.</p>}
        {rows.map((r) => (
          <label key={r.id} className={`of-prod ${picked.has(r.id) ? 'is-on' : ''}`}>
            <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} disabled={busy} />
            <span className="of-prod__code">{r.rackCode}</span>
            <span className="of-prod__meta">{r.rackName}</span>
          </label>
        ))}
      </div>

      <div className="of-picker__foot">
        <button type="button" className="of-ghost-btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="of-solid-btn" onClick={confirm} disabled={busy || picked.size === 0}>
          {busy ? 'Loading barcodes…' : `${confirmLabel} ${picked.size} rack${picked.size === 1 ? '' : 's'}`}
        </button>
      </div>
    </div>
  )
}

// ---------------- slot editor ----------------

function SlotEditor({ title, hint, hideQty, slots, onChange, categories, subsByCat, ensureSubs }) {
  const [pickerIndex, setPickerIndex] = useState(null)
  const [addingRack, setAddingRack] = useState(false)
  const [addingWholeRacks, setAddingWholeRacks] = useState(false)
  const [code, setCode] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanMsg, setScanMsg] = useState(null) // { kind: 'ok' | 'warn' | 'error', text }

  // Scan or type a barcode: the API finds its category and sub-category, and the matching row is
  // filled in and the barcode added to that row's custom group. A new row is added when needed.
  const scan = async () => {
    const barcode = code.trim()
    if (!barcode || scanning) return
    setScanning(true)
    setScanMsg(null)
    try {
      const p = await request(`${GROUP_API}/products/lookup?barcode=${encodeURIComponent(barcode)}`)
      const where = `${p.categoryName} / ${p.subCategoryName}`
      const catId = String(p.categoryId)
      const subId = String(p.subCategoryId)
      const at = slots.findIndex((s) => String(s.subCategoryId) === subId)

      if (at >= 0 && slots[at].isGroup && slots[at].barcodes.includes(p.barcode)) {
        setScanMsg({ kind: 'warn', text: `${p.barcode} is already added (${where})` })
        return
      }
      if (at >= 0 && slots[at].isGroup && slots[at].barcodes.length >= MAX_GROUP_BARCODES) {
        setScanMsg({ kind: 'warn', text: `A group can hold at most ${MAX_GROUP_BARCODES} barcodes` })
        return
      }

      if (at >= 0) {
        // this sub-category already has a row: add the barcode to its custom group
        onChange(
          slots.map((s, i) =>
            i === at ? { ...s, isGroup: true, barcodes: [...(s.isGroup ? s.barcodes : []), p.barcode] } : s
          )
        )
      } else {
        const blank = slots.findIndex((s) => !s.saved && !s.fromRack && !s.categoryId && !s.subCategoryId)
        if (blank < 0 && slots.length >= MAX_SLOTS) {
          setScanMsg({ kind: 'warn', text: `You can add at most ${MAX_SLOTS} rows` })
          return
        }
        const row = { ...emptySlot(), categoryId: catId, subCategoryId: subId, isGroup: true, barcodes: [p.barcode] }
        onChange(
          blank >= 0
            ? slots.map((s, i) => (i === blank ? { ...row, qty: s.qty } : s))
            : [...slots, row]
        )
        ensureSubs(catId)
      }

      setPickerIndex(null)
      setCode('')
      setScanMsg({ kind: 'ok', text: `Added ${p.barcode} · ${where}` })
    } catch (e) {
      setScanMsg({ kind: 'error', text: e.message })
    } finally {
      setScanning(false)
    }
  }

  const update = (i, patch) =>
    onChange(slots.map((s, idx) => (idx === i ? { ...s, ...patch } : s)))
  const remove = (i) => {
    setPickerIndex(null)
    // the last row is never removed, only emptied
    onChange(slots.length === 1 ? [emptySlot()] : slots.filter((_, idx) => idx !== i))
  }
  const add = () => onChange([...slots, emptySlot()])

  const blankAt = slots.findIndex((s) => !s.saved && !s.fromRack && !s.categoryId && !s.subCategoryId)
  const addRackGroup = (barcodes, rackId) => {
    const row = { ...emptySlot(), isGroup: true, fromRack: true, rackId, barcodes }
    onChange(
      blankAt >= 0 ? slots.map((s, i) => (i === blankAt ? { ...row, qty: s.qty } : s)) : [...slots, row]
    )
    setAddingRack(false)
  }

  const addWholeRacks = (barcodes, rackCodes) => {
    const row = { ...emptySlot(), isGroup: true, fromRack: true, rackCodes, barcodes }
    onChange(
      blankAt >= 0 ? slots.map((s, i) => (i === blankAt ? { ...row, qty: s.qty } : s)) : [...slots, row]
    )
    setAddingWholeRacks(false)
  }

  // Only plain sub-category rows block each other; groups are identified by their barcodes
  const takenElsewhere = (i) =>
    new Set(
      slots
        .filter((s, idx) => idx !== i && !s.isGroup)
        .map((s) => String(s.subCategoryId))
        .filter(Boolean)
    )

  return (
    <section className="of-block">
      <div className="of-block__head">
        <h2 className="of-block__title">{title}</h2>
        <span className="of-block__count">
          {slots.length}/{MAX_SLOTS}
        </span>
      </div>
      {hint && <p className="of-hint">{hint}</p>}

      <div className="of-scan">
        <input
          className="of-input"
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault() // Enter must not save the whole offer
            scan()
          }}
          placeholder="Scan or type a barcode to add it"
          aria-label="Scan or type a barcode"
          autoComplete="off"
        />
        <button type="button" className="of-solid-btn" onClick={scan} disabled={scanning || !code.trim()}>
          {scanning ? 'Checking…' : 'Add'}
        </button>
      </div>
      {scanMsg && <p className={`of-msg of-msg--${scanMsg.kind}`}>{scanMsg.text}</p>}

      {slots.map((s, i) => {
        const subs = s.categoryId ? subsByCat[s.categoryId] : null
        const taken = takenElsewhere(i)
        const catName = categories.find((c) => String(c.id) === String(s.categoryId))?.name
        const subName = subs?.find((sc) => String(sc.id) === String(s.subCategoryId))?.name
        const scopeLabel = subName ? `${subName}${catName ? ` (${catName})` : ''}` : 'the chosen sub-category'

        if (s.saved) {
          return (
            <div className={`of-slot ${hideQty ? 'of-slot--noqty' : ''}`} key={i}>
              <div className="of-groupbar of-groupbar--rack">
                <div className="of-groupbar__text">
                  <strong>{s.saved.subCategoryName ?? `#${s.saved.subCategoryId}`}</strong>
                  <span>{s.saved.isGroup ? 'Custom group' : 'Whole sub-category'}</span>
                </div>
              </div>
              {!hideQty && (
                <input
                  className="of-input of-input--qty"
                  type="number"
                  min="1"
                  step="1"
                  value={s.qty}
                  onChange={(e) => update(i, { qty: e.target.value })}
                  aria-label="Quantity"
                />
              )}
              <button type="button" className="of-icon-btn" onClick={() => remove(i)} aria-label="Remove row">
                <Trash2 size={16} />
              </button>
            </div>
          )
        }

        if (s.fromRack) {
          return (
            <div className={`of-slot ${hideQty ? 'of-slot--noqty' : ''}`} key={i}>
              <div className="of-groupbar of-groupbar--rack">
                <div className="of-groupbar__text">
                  <strong>
                    {s.rackCodes ? `Racks ${s.rackCodes.join(', ')}` : 'Rack group'} · {s.barcodes.length} barcode{s.barcodes.length === 1 ? '' : 's'}
                  </strong>
                  <span>
                    {s.barcodes.slice(0, 4).join(', ')}
                    {s.barcodes.length > 4 ? ` +${s.barcodes.length - 4} more` : ''}
                  </span>
                </div>
                <div className="of-groupbar__actions">
                  <button type="button" className="of-link-btn" onClick={() => setPickerIndex(i)}>
                    Edit
                  </button>
                </div>
              </div>

              {!hideQty && (
                <input
                  className="of-input of-input--qty"
                  type="number"
                  min="1"
                  step="1"
                  value={s.qty}
                  onChange={(e) => update(i, { qty: e.target.value })}
                  aria-label="Quantity"
                />
              )}

              <button type="button" className="of-icon-btn" onClick={() => remove(i)} aria-label="Remove row">
                <Trash2 size={16} />
              </button>

              {pickerIndex === i && (
                <div className="of-slot__extra">
                  <RackGroupPicker
                    initial={s.barcodes}
                    initialRackId={s.rackId}
                    onCancel={() => setPickerIndex(null)}
                    onConfirm={(barcodes, rackId) => {
                      update(i, { barcodes, rackId, rackCodes: null })
                      setPickerIndex(null)
                    }}
                  />
                </div>
              )}
            </div>
          )
        }

        return (
          <div className={`of-slot ${hideQty ? 'of-slot--noqty' : ''}`} key={i}>
            <select
              className="of-input"
              value={s.categoryId}
              onChange={(e) => {
                const v = e.target.value
                setPickerIndex(null)
                update(i, { categoryId: v, subCategoryId: '', isGroup: false, barcodes: [] })
                if (v) ensureSubs(v)
              }}
              aria-label="Category"
            >
              <option value="">Category…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              className="of-input"
              value={s.subCategoryId}
              disabled={!s.categoryId || !subs}
              onChange={(e) => {
                setPickerIndex(null)
                // a new sub-category throws away any group picked for the old one
                update(i, { subCategoryId: e.target.value, isGroup: false, barcodes: [] })
              }}
              aria-label="Sub-category"
            >
              <option value="">
                {!s.categoryId ? 'Pick a category first' : !subs ? 'Loading…' : 'Sub-category…'}
              </option>
              {(subs || [])
                .filter((sc) => !taken.has(String(sc.id)) || String(sc.id) === String(s.subCategoryId))
                .map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
            </select>

            {!hideQty && (
              <input
                className="of-input of-input--qty"
                type="number"
                min="1"
                step="1"
                value={s.qty}
                onChange={(e) => update(i, { qty: e.target.value })}
                aria-label="Quantity"
              />
            )}

            <button
              type="button"
              className="of-icon-btn"
              onClick={() => remove(i)}
              disabled={slots.length === 1}
              aria-label="Remove row"
            >
              <Trash2 size={16} />
            </button>

            {/* custom group option: appears once a sub-category is chosen */}
            {s.subCategoryId && pickerIndex !== i && !s.isGroup && (
              <div className="of-slot__extra">
                <button type="button" className="of-link-btn" onClick={() => setPickerIndex(i)}>
                  <Layers size={14} /> Create custom group from this sub-category
                </button>
              </div>
            )}

            {s.isGroup && pickerIndex !== i && (
              <div className="of-slot__extra">
                <div className="of-groupbar">
                  <div className="of-groupbar__text">
                    <strong>
                      Custom group · {s.barcodes.length} barcode{s.barcodes.length === 1 ? '' : 's'}
                    </strong>
                    <span>
                      {s.barcodes.slice(0, 4).join(', ')}
                      {s.barcodes.length > 4 ? ` +${s.barcodes.length - 4} more` : ''}
                    </span>
                    <span>The group name is created automatically when you save the offer.</span>
                  </div>
                  <div className="of-groupbar__actions">
                    <button type="button" className="of-link-btn" onClick={() => setPickerIndex(i)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="of-link-btn"
                      onClick={() => update(i, { isGroup: false, barcodes: [] })}
                    >
                      Use whole sub-category
                    </button>
                  </div>
                </div>
              </div>
            )}

            {pickerIndex === i && (
              <div className="of-slot__extra">
                <CustomGroupPicker
                  categoryId={s.categoryId}
                  subCategoryId={s.subCategoryId}
                  scopeLabel={scopeLabel}
                  initial={s.barcodes}
                  onCancel={() => setPickerIndex(null)}
                  onConfirm={(barcodes) => {
                    update(i, { isGroup: true, barcodes })
                    setPickerIndex(null)
                  }}
                />
              </div>
            )}
          </div>
        )
      })}

      <button type="button" className="of-ghost-btn" onClick={add} disabled={slots.length >= MAX_SLOTS}>
        <Plus size={16} /> Add sub-category
      </button>
      <button
        type="button"
        className="of-ghost-btn"
        onClick={() => setAddingRack(true)}
        disabled={addingRack || (blankAt < 0 && slots.length >= MAX_SLOTS)}
      >
        <Layers size={16} /> Add from a rack
      </button>
      <button
        type="button"
        className="of-ghost-btn"
        onClick={() => setAddingWholeRacks(true)}
        disabled={addingWholeRacks || (blankAt < 0 && slots.length >= MAX_SLOTS)}
      >
        <Layers size={16} /> Select whole racks
      </button>
      {addingRack && <RackGroupPicker initial={[]} onCancel={() => setAddingRack(false)} onConfirm={addRackGroup} />}
      {addingWholeRacks && <WholeRackPicker onCancel={() => setAddingWholeRacks(false)} onConfirm={addWholeRacks} />}
    </section>
  )
}

// ---------------- helpers for the list ----------------

function rewardText(o) {
  if (o.offerTypeId === 1) return `₹${o.flatAmount} off`
  if (o.offerTypeId === 2) return `${o.discountPercentage}% off`
  if (o.offerTypeId === 4) return `Bundle at ₹${o.comboPrice}`
  if (o.offerTypeId === 5) return `Every item at ₹${o.comboPrice}`
  if (o.offerTypeId === 6) return `Purchase price + ₹${o.flatAmount}`
  if (o.discountPercentage > 0) return `GET items ${o.discountPercentage}% off`
  if (o.flatAmount > 0) return `GET items ₹${o.flatAmount} off`
  return 'GET items free'
}

// subCategoryName is the sub-category name, or the group name when isGroup is true
const slotsText = (slots, hideQty) =>
  slots
    .map((s) => {
      const label = s.subCategoryName ?? `#${s.subCategoryId}`
      return `${label}${s.isGroup ? ' (custom group)' : ''}${hideQty ? '' : ` × ${s.qty}`}`
    })
    .join(', ')

// ---------------- edit products of a saved offer ----------------
// Changes to a custom group are saved immediately.

function GroupEditor({ groupId }) {
  const [group, setGroup] = useState(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null) // { kind, text }
  const [fromRack, setFromRack] = useState(false)
  const [wholeRacks, setWholeRacks] = useState(false)

  const load = useCallback(
    () =>
      request(`${GROUP_API}/${groupId}`)
        .then(setGroup)
        .catch((e) => setMsg({ kind: 'error', text: e.message })),
    [groupId]
  )

  useEffect(() => {
    load()
  }, [load])

  // Runs one change, then reloads the group so the list matches the server
  const change = async (action) => {
    if (busy) return
    setBusy(true)
    setMsg(null)
    try {
      setMsg({ kind: 'ok', text: await action() })
      await load()
    } catch (e) {
      setMsg({ kind: 'error', text: e.message })
    } finally {
      setBusy(false)
    }
  }

  const add = () => {
    const barcode = code.trim()
    if (!barcode) return
    change(async () => {
      const res = await request(`${GROUP_API}/${groupId}/scan`, {
        method: 'POST',
        body: JSON.stringify({ barcode }),
      })
      setCode('')
      return res.alreadyInGroup ? `${barcode} is already in this offer` : `Added ${barcode}`
    })
  }

  const remove = (barcode) =>
    change(async () => {
      await request(`${GROUP_API}/${groupId}/barcodes?barcode=${encodeURIComponent(barcode)}`, {
        method: 'DELETE',
      })
      return `Removed ${barcode}`
    })

  const addFromRack = (barcodes) => {
    setFromRack(false)
    setWholeRacks(false)
    change(async () => {
      await request(`${GROUP_API}/${groupId}/barcodes`, {
        method: 'POST',
        body: JSON.stringify({ barcodes }),
      })
      return 'Barcodes from the rack are in the offer'
    })
  }

  return (
    <>
      <div className="of-scan">
        <input
          className="of-input"
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Scan or type a barcode to add"
          aria-label="Barcode to add"
          autoComplete="off"
        />
        <button type="button" className="of-solid-btn" onClick={add} disabled={busy || !code.trim()}>
          Add
        </button>
      </div>

      {fromRack ? (
        <RackGroupPicker initial={[]} confirmLabel="Add" onCancel={() => setFromRack(false)} onConfirm={addFromRack} />
      ) : (
        <button type="button" className="of-link-btn" onClick={() => setFromRack(true)} disabled={busy}>
          <Layers size={14} /> Add from a rack
        </button>
      )}

      {wholeRacks ? (
        <WholeRackPicker confirmLabel="Add" onCancel={() => setWholeRacks(false)} onConfirm={addFromRack} />
      ) : (
        <button type="button" className="of-link-btn" onClick={() => setWholeRacks(true)} disabled={busy}>
          <Layers size={14} /> Add whole racks
        </button>
      )}

      {msg && <p className={`of-msg of-msg--${msg.kind}`}>{msg.text}</p>}

      {!group ? (
        !msg && <p className="of-hint">Loading…</p>
      ) : (
        <div className="of-picker__list">
          {group.barcodes.map((b) => (
            <div className="of-member" key={b}>
              <span className="of-prod__code">{b}</span>
              <button type="button" className="of-link-btn" onClick={() => remove(b)} disabled={busy}>
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function OfferProducts({ offer, onChanged }) {
  const [picking, setPicking] = useState(null) // key of the whole sub-category slot being narrowed
  const [err, setErr] = useState('')

  // A whole sub-category has no barcode list, so it is first turned into a custom group
  const narrow = async (side, index, barcodes) => {
    setErr('')
    let groupId = null
    try {
      // not locked to the sub-category, so other products can be added later
      const group = await request(GROUP_API, { method: 'POST', body: JSON.stringify({ barcodes }) })
      groupId = group.id

      const slotsFor = (name) =>
        offer[name].map((s, i) => ({
          subCategoryId: s.subCategoryId,
          tempGroupId: name === side && i === index ? groupId : s.tempGroupId,
          isGroup: name === side && i === index ? true : s.isGroup,
          qty: s.qty,
        }))

      await request(`${API}/${offer.id}`, {
        method: 'PUT',
        body: JSON.stringify({ ...offer, buySlots: slotsFor('buySlots'), getSlots: slotsFor('getSlots') }),
      })
      setPicking(null)
      onChanged()
    } catch (e) {
      if (groupId) await request(`${GROUP_API}/${groupId}`, { method: 'DELETE' }).catch(() => {})
      setErr(e.message)
    }
  }

  return (
    <div className="of-offer__products">
      {err && <p className="of-msg of-msg--error">{err}</p>}

      {['buySlots', 'getSlots'].flatMap((side) =>
        offer[side].map((s, i) => {
          const key = `${side}-${i}`
          return (
            <div className="of-offer__slot" key={key}>
              <strong>
                {side === 'buySlots' ? 'Buy' : 'Get'}: {s.subCategoryName ?? `#${s.subCategoryId}`}
              </strong>

              {s.isGroup ? (
                <GroupEditor groupId={s.tempGroupId} />
              ) : picking === key ? (
                <CustomGroupPicker
                  subCategoryId={s.subCategoryId}
                  scopeLabel={s.subCategoryName ?? 'this sub-category'}
                  initial={[]}
                  onCancel={() => setPicking(null)}
                  onConfirm={(barcodes) => narrow(side, i, barcodes)}
                />
              ) : (
                <>
                  <p className="of-hint">Every product in this sub-category is included.</p>
                  <button type="button" className="of-link-btn" onClick={() => setPicking(key)}>
                    Choose specific barcodes
                  </button>
                </>
              )}
            </div>
          )
        })
      )}
    </div>
  )
}

// ---------------- the page ----------------

// onBack is supplied by ProductDiscounts, which swaps this page in on the same route
export function OfferTypePage({ config, onBack }) {
  const [categories, setCategories] = useState([])
  const [subsByCat, setSubsByCat] = useState({})
  const [offers, setOffers] = useState([])
  const [editingId, setEditingId] = useState(null) // offer whose products are open
  const [editOffer, setEditOffer] = useState(null) // offer loaded in the form, null = new offer

  const [name, setName] = useState('')
  const [validFrom, setValidFrom] = useState('')
  const [validTill, setValidTill] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [immuneToCoupon, setImmuneToCoupon] = useState(false)
  const [buySlots, setBuySlots] = useState([emptySlot()])
  const [getSlots, setGetSlots] = useState([emptySlot()])

  const defaultAmount = config.reward === 'costplus' ? '100' : ''
  const [amount, setAmount] = useState(defaultAmount) // flat amount, percentage, bundle price or cost-plus margin
  const [getMode, setGetMode] = useState('free') // bxgy: free | percent | flat

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    const id = 'offers-font-link'
    if (!document.getElementById(id)) {
      const link = document.createElement('link')
      link.id = id
      link.rel = 'stylesheet'
      link.href =
        'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=Inter:wght@400;500;600&display=swap'
      document.head.appendChild(link)
    }
  }, [])

  const loadOffers = useCallback(async () => {
    try {
      const all = await request(API)
      setOffers(all.filter((o) => o.offerTypeId === config.typeId))
    } catch (e) {
      setError(e.message)
    }
  }, [config.typeId])

  useEffect(() => {
    request(`${API}/categories`)
      .then(setCategories)
      .catch((e) => setError(e.message))
    loadOffers()
  }, [loadOffers])

  const ensureSubs = useCallback(
    async (catId) => {
      if (!catId || subsByCat[catId]) return
      try {
        const list = await request(`${API}/categories/${catId}/subcategories`)
        setSubsByCat((p) => ({ ...p, [catId]: list }))
      } catch (e) {
        setError(e.message)
      }
    },
    [subsByCat]
  )

  const resetForm = () => {
    setEditOffer(null)
    setName('')
    setValidFrom('')
    setValidTill('')
    setIsActive(true)
    setImmuneToCoupon(false)
    setBuySlots([emptySlot()])
    setGetSlots([emptySlot()])
    setAmount(defaultAmount)
    setGetMode('free')
  }

  // Loads a saved offer into the form
  const startEdit = (o) => {
    const toRows = (list) =>
      list.length ? list.map((s) => ({ ...emptySlot(), qty: s.qty, saved: s })) : [emptySlot()]
    const percent = o.discountPercentage > 0 ? o.discountPercentage : null
    const flat = o.flatAmount > 0 ? o.flatAmount : null

    setEditOffer(o)
    setEditingId(null)
    setError('')
    setSuccess('')
    setName(o.name)
    setValidFrom(o.validFrom ? o.validFrom.slice(0, 10) : '')
    setValidTill(o.validTill ? o.validTill.slice(0, 10) : '')
    setIsActive(o.isActive)
    setImmuneToCoupon(o.immuneToCoupon)
    setBuySlots(toRows(o.buySlots))
    setGetSlots(toRows(o.getSlots))
    setGetMode(percent ? 'percent' : flat ? 'flat' : 'free')
    setAmount(String(o.comboPrice ?? percent ?? flat ?? ''))
    document.querySelector('.of-page form')?.scrollIntoView({ behavior: 'smooth' })
  }

  const validateSlots = (slots, label) => {
    for (const s of slots) {
      if (!s.saved && !s.fromRack && !s.categoryId) return `Choose a category for every ${label} row`
      if (!s.saved && !s.fromRack && !s.subCategoryId) return `Choose a sub-category for every ${label} row`
      if (s.isGroup && s.barcodes.length === 0) {
        return `Pick at least one barcode for the custom group in ${label}`
      }
    }
    if (slots.some((s) => !(Number(s.qty) >= 1))) return `Every ${label} quantity must be at least 1`
    return null
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSuccess('')

    if (!name.trim()) return setError('Give the offer a name')

    let msg = validateSlots(buySlots, 'BUY')
    if (msg) return setError(msg)
    if (config.hasGet) {
      msg = validateSlots(getSlots, 'GET')
      if (msg) return setError(msg)
    }

    const value = Number(amount)
    let flatAmount = null
    let discountPercentage = null
    let comboPrice = null

    if (config.reward === 'flat') {
      if (!(value > 0)) return setError('Enter a flat amount greater than 0')
      flatAmount = value
    } else if (config.reward === 'percent') {
      if (!(value > 0 && value <= 100)) return setError('Percentage must be between 0 and 100')
      discountPercentage = value
    } else if (config.reward === 'combo') {
      if (!(value > 0)) return setError('Enter a bundle price greater than 0')
      comboPrice = value
    } else if (config.reward === 'fixed') {
      if (!(value > 0)) return setError('Enter a selling price greater than 0')
      comboPrice = value
    } else if (config.reward === 'costplus') {
      if (!(value > 0)) return setError('Enter an amount greater than 0 to keep over the purchase price')
      flatAmount = value
    } else if (config.reward === 'getReward') {
      if (getMode === 'percent') {
        if (!(value > 0 && value <= 100)) return setError('Percentage must be between 0 and 100')
        discountPercentage = value
      } else if (getMode === 'flat') {
        if (!(value > 0)) return setError('Enter a flat amount greater than 0')
        flatAmount = value
      }
    }

    setSaving(true)

    // Groups created during this save. If anything fails they are deleted again,
    // so a failed offer never leaves orphan groups behind.
    const createdGroupIds = []

    // Turns UI slots into API slots. A custom-group slot first creates its group:
    //   POST /api/MTempGroup { subCategoryId, barcodes }
    // The backend checks every barcode belongs to that sub-category, auto-generates the group name,
    // saves the barcodes and returns the group id. That id goes into the offer slot with isGroup = true,
    // and the offer API then sets the slot's IsTempGrp flag and stores the id in its TempGrp column.
    const resolveSlots = async (list) => {
      const out = []

      for (const s of list) {
        if (s.saved) {
          const { subCategoryId, tempGroupId, isGroup } = s.saved
          out.push({ subCategoryId, tempGroupId, isGroup, qty: Number(s.qty) })
        } else if (s.isGroup) {
          const group = await request(GROUP_API, {
            method: 'POST',
            body: JSON.stringify({
              // a rack group may mix sub-categories, so it is not locked to one
              subCategoryId: s.fromRack ? null : Number(s.subCategoryId),
              barcodes: s.barcodes,
            }),
          })

          createdGroupIds.push(group.id)

          out.push({
            subCategoryId: s.fromRack ? null : Number(s.subCategoryId),
            tempGroupId: Number(group.id),
            isGroup: true,
            qty: Number(s.qty),
          })
        } else {
          out.push({
            subCategoryId: Number(s.subCategoryId),
            tempGroupId: null,
            isGroup: false,
            qty: Number(s.qty),
          })
        }
      }

      return out
    }

    try {
      const buy = await resolveSlots(buySlots)
      const get = config.hasGet ? await resolveSlots(getSlots) : []

      const payload = {
        name: name.trim(),
        offerTypeId: config.typeId,
        isActive,
        // The offer runs from the start of the first day to the end of the last day
        validFrom: validFrom ? `${validFrom}T00:00:00` : null,
        validTill: validTill ? `${validTill}T23:59:59` : null,
        immuneToCoupon,
        buySlots: buy,
        getSlots: get,
        comboPrice,
        discountPercentage,
        flatAmount,
      }

      await request(editOffer ? `${API}/${editOffer.id}` : API, {
        method: editOffer ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      })
      setSuccess(editOffer ? 'Changes saved' : 'Offer saved')
      resetForm()
      loadOffers()
    } catch (err) {
      await Promise.allSettled(
        createdGroupIds.map((id) => request(`${GROUP_API}/${id}`, { method: 'DELETE' }))
      )
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const toggleStatus = async (o) => {
    setError('')
    try {
      await request(`${API}/${o.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !o.isActive }),
      })
      if (editOffer?.id === o.id) setIsActive(!o.isActive)
      loadOffers()
    } catch (err) {
      setError(err.message)
    }
  }

  const removeOffer = async (o) => {
    if (!window.confirm(`Delete "${o.name}"? This cannot be undone.`)) return
    setError('')
    try {
      await request(`${API}/${o.id}`, { method: 'DELETE' })
      if (editOffer?.id === o.id) resetForm()
      loadOffers()
    } catch (err) {
      setError(err.message)
    }
  }

  const rewardLabel =
    config.reward === 'flat'
      ? 'Flat amount off (₹)'
      : config.reward === 'percent'
      ? 'Discount percentage (%)'
      : config.reward === 'combo'
      ? 'Bundle price (₹)'
      : config.reward === 'fixed'
      ? 'Price for each item (₹)'
      : config.reward === 'costplus'
      ? 'Amount to keep over the purchase price (₹)'
      : getMode === 'percent'
      ? 'Percentage off the GET items (%)'
      : 'Flat amount off the GET items (₹)'

  const showAmountInput = config.reward !== 'getReward' || getMode !== 'free'

  return (
    <div className="of-page" style={{ '--base': config.base, '--deep': config.deep }}>
      <div className="of-wrap">
        <button type="button" className="of-back" onClick={onBack}>
          <ArrowLeft size={18} strokeWidth={2.2} />
          <span>Product Discount</span>
        </button>

        <header className="of-hero">
          <h1>{config.title}</h1>
          <p>{config.blurb}</p>
        </header>

        <form onSubmit={handleSubmit} noValidate>
          <section className="of-block">
            <h2 className="of-block__title">Details</h2>

            <label className="of-field">
              <span>Offer name</span>
              <input
                className="of-input"
                type="text"
                maxLength={150}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Diwali weekend special"
              />
            </label>

            <label className="of-field">
              <span>Start date (leave empty to start now)</span>
              <input
                className="of-input"
                type="date"
                value={validFrom}
                max={validTill || undefined}
                onChange={(e) => setValidFrom(e.target.value)}
              />
            </label>

            <label className="of-field">
              <span>End date (leave empty if it never expires)</span>
              <input
                className="of-input"
                type="date"
                value={validTill}
                min={validFrom || undefined}
                onChange={(e) => setValidTill(e.target.value)}
              />
            </label>

            <label className="of-check">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              <span>Active</span>
            </label>
            <label className="of-check">
              <input
                type="checkbox"
                checked={immuneToCoupon}
                onChange={(e) => setImmuneToCoupon(e.target.checked)}
              />
              <span>Immune to coupons (coupons can’t be used with this offer)</span>
            </label>
          </section>

          <SlotEditor
            title={config.hasGet ? 'BUY — customer buys' : 'Applies to'}
            hint={`Scan a barcode and its category and sub-category are filled in for you, or pick them yourself${config.hideQty ? '' : ' and set how many units are needed'}. Scanned barcodes form a custom group.`}
            hideQty={config.hideQty}
            slots={buySlots}
            onChange={setBuySlots}
            categories={categories}
            subsByCat={subsByCat}
            ensureSubs={ensureSubs}
          />

          {config.hasGet && (
            <SlotEditor
              title="GET — customer receives"
              hint="Scan the barcodes the customer gets, or pick the sub-categories and quantities yourself."
              slots={getSlots}
              onChange={setGetSlots}
              categories={categories}
              subsByCat={subsByCat}
              ensureSubs={ensureSubs}
            />
          )}

          <section className="of-block">
            <h2 className="of-block__title">Reward</h2>

            {config.reward === 'getReward' && (
              <div className="of-radios" role="radiogroup" aria-label="GET reward">
                {[
                  ['free', 'Free'],
                  ['percent', '% off'],
                  ['flat', 'Flat ₹ off'],
                ].map(([val, label]) => (
                  <label key={val} className={`of-radio ${getMode === val ? 'is-on' : ''}`}>
                    <input
                      type="radio"
                      name="getMode"
                      value={val}
                      checked={getMode === val}
                      onChange={() => {
                        setGetMode(val)
                        setAmount('')
                      }}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            )}

            {showAmountInput && (
              <label className="of-field">
                <span>{rewardLabel}</span>
                <input
                  className="of-input"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            )}

            {config.reward === 'costplus' && (
              <p className="of-hint">
                The price is never raised above the MRP. Barcodes that already have another running offer are skipped.
              </p>
            )}
          </section>

          {error && (
            <p className="of-msg of-msg--error" role="alert">
              {error}
            </p>
          )}
          {success && <p className="of-msg of-msg--ok">{success}</p>}

          <button type="submit" className="of-primary" disabled={saving}>
            {saving ? 'Saving…' : editOffer ? 'Save changes' : 'Save offer'}
          </button>
          {editOffer && (
            <button type="button" className="of-ghost-btn" onClick={resetForm} disabled={saving}>
              Cancel editing {editOffer.name}
            </button>
          )}
        </form>

        <section className="of-list">
          <h2 className="of-block__title">Existing {config.title} offers</h2>
          {offers.length === 0 && <p className="of-hint">Nothing here yet.</p>}

          {offers.map((o) => {
            const status = o.isExpired ? 'Expired' : !o.isActive ? 'Inactive' : o.isUpcoming ? 'Scheduled' : 'Active'
            return (
              <article className="of-offer" key={o.id}>
                <div className="of-offer__main">
                  <div className="of-offer__top">
                    <strong>{o.name}</strong>
                    <span className={`of-badge of-badge--${status.toLowerCase()}`}>{status}</span>
                    {o.immuneToCoupon && <span className="of-badge of-badge--note">No coupons</span>}
                  </div>
                  <p className="of-offer__line">{rewardText(o)}</p>
                  <p className="of-offer__line">
                    {config.hideQty ? 'Applies to' : 'Buy'}: {slotsText(o.buySlots, config.hideQty)}
                    {config.hasGet && o.getSlots.length > 0 && <> · Get: {slotsText(o.getSlots)}</>}
                  </p>
                  {(o.validFrom || o.validTill) && (
                    <p className="of-offer__line">
                      Runs {o.validFrom ? new Date(o.validFrom).toLocaleDateString('en-IN') : 'now'} to{' '}
                      {o.validTill ? new Date(o.validTill).toLocaleDateString('en-IN') : 'no end date'}
                    </p>
                  )}
                </div>
                <div className="of-offer__actions">
                  <button type="button" className="of-link-btn" onClick={() => startEdit(o)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="of-link-btn"
                    disabled={editOffer?.id === o.id}
                    onClick={() => setEditingId(editingId === o.id ? null : o.id)}
                    aria-expanded={editingId === o.id}
                  >
                    {editingId === o.id ? 'Done' : 'Edit products'}
                  </button>
                  <button type="button" className="of-link-btn" onClick={() => toggleStatus(o)}>
                    <Power size={14} /> {o.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    className="of-icon-btn of-icon-btn--danger"
                    onClick={() => removeOffer(o)}
                    aria-label="Delete"
                    title="Delete"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                {editingId === o.id && <OfferProducts offer={o} onChanged={loadOffers} />}
              </article>
            )
          })}
        </section>
      </div>

      <style>{`
        .of-page {
          background: #F1F0F5;
          font-family: 'Inter', system-ui, sans-serif;
          min-height: 100%;
          padding: 20px 16px 40px;
          box-sizing: border-box;
          color: #1C1A24;
        }
        .of-wrap { max-width: 640px; margin: 0 auto; }

        .of-back {
          display: inline-flex; align-items: center; gap: 6px;
          border: none; background: transparent; padding: 6px 8px 6px 0;
          font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: 14px;
          color: #1C1A24; cursor: pointer; -webkit-tap-highlight-color: transparent;
        }

        .of-hero {
          margin: 10px 0 18px; padding: 18px 16px; border-radius: 18px; color: #fff;
          background: linear-gradient(155deg, var(--base) 0%, var(--deep) 100%);
          box-shadow: 0 8px 20px -10px rgba(28, 26, 36, 0.45);
        }
        .of-hero h1 {
          font-family: 'Space Grotesk', sans-serif; font-weight: 700;
          font-size: clamp(22px, 5vw, 28px); margin: 0 0 4px;
        }
        .of-hero p { margin: 0; font-size: 13px; opacity: 0.82; line-height: 1.4; }

        .of-block {
          background: #fff; border-radius: 16px; padding: 16px 14px; margin-bottom: 14px;
          box-shadow: 0 4px 14px -10px rgba(28, 26, 36, 0.4);
        }
        .of-block__head { display: flex; justify-content: space-between; align-items: baseline; }
        .of-block__title {
          font-family: 'Space Grotesk', sans-serif; font-size: 15px; font-weight: 700;
          margin: 0 0 10px; color: #1C1A24;
        }
        .of-block__count { font-size: 12px; color: #8A85A0; font-weight: 600; }
        .of-hint { font-size: 12.5px; color: #6B667F; margin: -4px 0 12px; line-height: 1.4; }

        .of-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
        .of-field > span { font-size: 12.5px; font-weight: 600; color: #4A4560; }

        .of-input {
          width: 100%; box-sizing: border-box; min-height: 42px; padding: 9px 11px;
          border: 1.5px solid #D9D6E4; border-radius: 10px; background: #FAFAFD;
          font: inherit; font-size: 14px; color: #1C1A24;
        }
        .of-input:focus { outline: none; border-color: var(--base); background: #fff; }
        .of-input:disabled { opacity: 0.6; }

        .of-check { display: flex; align-items: center; gap: 9px; font-size: 13.5px; padding: 6px 0; cursor: pointer; }
        .of-check input { width: 18px; height: 18px; accent-color: var(--base); }

        .of-slot {
          display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 10px;
          padding-bottom: 10px; border-bottom: 1px dashed #E2DFEC;
        }
        .of-slot .of-input--qty { grid-column: 1; }
        .of-slot .of-icon-btn { grid-column: 2; justify-self: end; }
        .of-slot__extra { grid-column: 1 / -1; }
        .of-groupbar--rack { grid-column: span 2; min-width: 0; }

        .of-icon-btn {
          width: 40px; height: 40px; border-radius: 10px; border: 1.5px solid #D9D6E4;
          background: #fff; color: #4A4560; display: inline-flex; align-items: center;
          justify-content: center; cursor: pointer; -webkit-tap-highlight-color: transparent;
        }
        .of-icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .of-icon-btn--danger { color: #B3261E; }
        .of-icon-btn--sm { width: 30px; height: 30px; border-radius: 8px; }

        .of-ghost-btn {
          display: inline-flex; align-items: center; gap: 6px; border: 1.5px dashed var(--base);
          background: transparent; color: var(--deep); font-weight: 600; font-size: 13.5px;
          padding: 9px 14px; border-radius: 10px; cursor: pointer;
        }
        .of-ghost-btn:disabled { opacity: 0.45; cursor: not-allowed; }

        .of-solid-btn {
          border: none; background: var(--base); color: #fff; font-weight: 600; font-size: 13.5px;
          padding: 10px 16px; border-radius: 10px; cursor: pointer;
        }
        .of-solid-btn:disabled { opacity: 0.45; cursor: not-allowed; }

        .of-link-btn {
          display: inline-flex; align-items: center; gap: 6px; border: none; background: transparent;
          color: var(--deep); font-weight: 600; font-size: 13px; padding: 6px 0; cursor: pointer;
          text-decoration: underline; text-underline-offset: 3px;
        }
        .of-link-btn:disabled { opacity: 0.4; cursor: not-allowed; }

        .of-groupbar {
          display: flex; justify-content: space-between; gap: 10px; align-items: flex-start;
          background: #F4F2FA; border: 1.5px solid var(--base); border-radius: 12px; padding: 10px 12px;
        }
        .of-groupbar__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: 12.5px; color: #4A4560; word-break: break-word; }
        .of-groupbar__text strong { color: #1C1A24; font-size: 13.5px; }
        .of-groupbar__actions { display: flex; flex-direction: column; align-items: flex-end; flex-shrink: 0; }

        .of-picker {
          border: 1.5px solid var(--base); border-radius: 14px; padding: 12px; background: #FCFBFF;
        }
        .of-picker__head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; font-size: 14px; }
        .of-scan { display: flex; gap: 8px; margin-bottom: 8px; }
        .of-scan .of-solid-btn { white-space: nowrap; }
        .of-search { position: relative; margin-bottom: 8px; }
        .of-search svg { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: #8A85A0; pointer-events: none; }
        .of-search .of-input { padding-left: 32px; }
        .of-picker__bar { display: flex; justify-content: space-between; align-items: center; font-size: 13px; margin-bottom: 6px; }
        .of-picker__bar-actions { display: flex; gap: 14px; }
        .of-picker__list {
          max-height: 260px; overflow-y: auto; border: 1px solid #E2DFEC; border-radius: 10px;
          background: #fff; margin-bottom: 10px;
        }
        .of-picker__list .of-hint { margin: 12px; }
        .of-prod {
          display: grid; grid-template-columns: 22px 1fr; gap: 2px 10px; align-items: center;
          padding: 9px 12px; border-bottom: 1px solid #F0EEF6; cursor: pointer;
        }
        .of-prod:last-child { border-bottom: none; }
        .of-prod.is-on { background: #F1EEFA; }
        .of-prod input { width: 18px; height: 18px; accent-color: var(--base); grid-row: 1 / span 2; }
        .of-prod__code { font-weight: 600; font-size: 13.5px; }
        .of-prod__meta { font-size: 12px; color: #6B667F; }
        .of-prod__offer { display: flex; align-items: center; gap: 4px; color: #1E6B35; font-weight: 600; }
        .of-picker__foot { display: flex; justify-content: flex-end; gap: 8px; }

        .of-radios { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
        .of-radio {
          display: inline-flex; align-items: center; padding: 8px 14px; border-radius: 999px;
          border: 1.5px solid #D9D6E4; font-size: 13.5px; font-weight: 600; cursor: pointer; background: #fff;
        }
        .of-radio input { position: absolute; opacity: 0; pointer-events: none; }
        .of-radio.is-on { background: var(--base); border-color: var(--base); color: #fff; }

        .of-msg { font-size: 13.5px; border-radius: 10px; padding: 10px 12px; margin: 0 0 12px; }
        .of-msg--error { background: #FDECEA; color: #8C1D18; }
        .of-msg--warn { background: #FFF1DA; color: #8F5720; }
        .of-msg--ok { background: #E6F4EA; color: #1E6B35; }

        .of-primary {
          width: 100%; min-height: 48px; border: none; border-radius: 14px; cursor: pointer;
          font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: 15px; color: #fff;
          background: linear-gradient(155deg, var(--base) 0%, var(--deep) 100%);
          box-shadow: 0 8px 20px -10px rgba(28, 26, 36, 0.5);
        }
        .of-primary:disabled { opacity: 0.6; cursor: wait; }

        .of-list { margin-top: 28px; }
        .of-offer {
          display: flex; gap: 10px; justify-content: space-between; align-items: flex-start;
          background: #fff; border-radius: 14px; padding: 12px 12px 12px 14px; margin-bottom: 10px;
          box-shadow: 0 4px 14px -10px rgba(28, 26, 36, 0.4);
        }
        .of-offer { flex-wrap: wrap; }
        .of-offer__main { min-width: 0; }
        .of-offer__products { flex-basis: 100%; grid-column: 1 / -1; border-top: 1px dashed #E2DFEC; padding-top: 10px; }
        .of-offer__slot { margin-bottom: 14px; font-size: 13.5px; }
        .of-offer__slot .of-scan { margin-top: 8px; }
        .of-member { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 6px 10px; }
        .of-offer__top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
        .of-offer__line { margin: 2px 0 0; font-size: 12.5px; color: #5C5772; line-height: 1.4; word-break: break-word; }
        .of-offer__actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 12px; }

        .of-badge { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; }
        .of-badge--active { background: #E6F4EA; color: #1E6B35; }
        .of-badge--inactive { background: #ECEAF2; color: #5C5772; }
        .of-badge--expired { background: #FDECEA; color: #8C1D18; }
        .of-badge--note { background: #FFF1DA; color: #8F5720; }
        .of-badge--scheduled { background: #E3EEFB; color: #204E78; }

        @media (min-width: 480px) {
          .of-slot { grid-template-columns: 1.2fr 1.2fr 80px 40px; align-items: center; }
          .of-slot .of-input--qty, .of-slot .of-icon-btn { grid-column: auto; }
          .of-slot .of-slot__extra { grid-column: 1 / -1; }
          .of-slot--noqty { grid-template-columns: 1fr 1fr 40px; }
        }
      `}</style>
    </div>
  )
}

export default OfferTypePage