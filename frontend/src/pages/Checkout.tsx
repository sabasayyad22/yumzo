import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { Empty, Qty } from '../components'
import { LocationPicker } from '../location'
import { useAuth, useCart, useGeo, useToast } from '../state'
import type { Address, Order, Place, Quote } from '../types'
import { money } from '../util'

export default function Checkout() {
  const { user } = useAuth()
  const cart = useCart()
  const toast = useToast()
  const nav = useNavigate()
  const [addresses, setAddresses] = useState<Address[]>([])
  const [addrId, setAddrId] = useState<number | 'new' | null>(null)
  const { loc } = useGeo()
  const [newAddr, setNewAddr] = useState({ label: 'Home', line: '' })
  const [spot, setSpot] = useState<Place | null>(null)
  const [exact, setExact] = useState<{ lat: number; lng: number } | null>(null) // "use my exact location"
  const [couponInput, setCouponInput] = useState('')
  const [coupon, setCoupon] = useState('')
  const [method, setMethod] = useState<'ONLINE' | 'COD'>('ONLINE')
  const [notes, setNotes] = useState('')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteErr, setQuoteErr] = useState('')
  const [busy, setBusy] = useState(false)

  const isCustomer = user?.role === 'customer'
  useEffect(() => {
    if (!isCustomer) return
    api<Address[]>('/auth/addresses').then((a) => {
      setAddresses(a)
      setAddrId((cur) => cur ?? (a[0]?.id ?? 'new'))
    })
  }, [isCustomer])

  // the new-address form starts in the city the customer is browsing
  useEffect(() => {
    if (loc && !spot) setSpot({ country_code: loc.country_code, city: loc.city, area: '', lat: 0, lng: 0 })
  }, [loc, spot])

  const selected = typeof addrId === 'number' ? addresses.find((a) => a.id === addrId) : undefined
  const newCoords = exact ?? (spot && spot.lat !== 0 ? { lat: spot.lat, lng: spot.lng } : null)
  const coords = selected ? { lat: selected.lat, lng: selected.lng } : addrId === 'new' ? newCoords : null
  const linesKey = JSON.stringify(cart.lines.map((l) => [l.item.id, l.qty]))

  useEffect(() => {
    if (!isCustomer || !cart.restaurantId || !coords || !cart.lines.length) return
    let live = true
    setQuoteErr('')
    api<Quote>('/quote', {
      body: {
        restaurant_id: cart.restaurantId,
        items: cart.lines.map((l) => ({ menu_item_id: l.item.id, quantity: l.qty })),
        lat: coords.lat,
        lng: coords.lng,
        coupon_code: coupon,
      },
    })
      .then((q) => live && setQuote(q))
      .catch((e) => {
        if (!live) return
        setQuote(null)
        setQuoteErr(e.message)
        if (coupon && /coupon/i.test(e.message)) setCoupon('')
      })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCustomer, cart.restaurantId, linesKey, coords?.lat, coords?.lng, coupon])

  if (cart.lines.length === 0)
    return (
      <div className="container">
        <Empty icon="" title="Your cart is empty">
          <p>Hungry? Pick something tasty.</p>
          <Link className="btn" to="/">Browse restaurants</Link>
        </Empty>
      </div>
    )

  if (!user)
    return (
      <div className="container" style={{ maxWidth: 520, marginTop: 40 }}>
        <div className="card">
          <h2>Almost there!</h2>
          <p className="muted">Log in or create an account to place your order. Your cart will wait for you.</p>
          <div className="row">
            <Link to="/login" state={{ from: '/checkout' }} className="btn">Log in</Link>
            <Link to="/register" state={{ from: '/checkout' }} className="btn ghost">Sign up</Link>
          </div>
        </div>
      </div>
    )
  if (!isCustomer)
    return (
      <div className="container"><Empty icon="" title="Only customer accounts can place orders" /></div>
    )

  function useMyLocation() {
    if (!navigator.geolocation) return toast.err('Location is not available in this browser')
    navigator.geolocation.getCurrentPosition(
      (p) => { setExact({ lat: p.coords.latitude, lng: p.coords.longitude }); toast.ok('Using your exact location') },
      () => toast.err('Could not get your location. Pick your neighbourhood instead.'),
      { timeout: 8000 },
    )
  }

  async function saveAddress() {
    if (newAddr.line.trim().length < 5) return toast.err('Enter your flat / building / street')
    if (!spot || !newCoords) return toast.err('Choose your neighbourhood first')
    try {
      const a = await api<Address>('/auth/addresses', {
        body: {
          label: newAddr.label,
          line: `${newAddr.line.trim()}, ${spot.area}, ${spot.city}`,
          area: spot.area,
          lat: newCoords.lat,
          lng: newCoords.lng,
        },
      })
      setExact(null)
      setAddresses((x) => [...x, a])
      setAddrId(a.id)
      setNewAddr((s) => ({ ...s, line: '' }))
      toast.ok('Address saved')
    } catch (e) {
      toast.err((e as Error).message)
    }
  }

  async function place() {
    if (!selected) return toast.err('Choose or save a delivery address first')
    setBusy(true)
    try {
      const order = await api<Order>('/orders', {
        body: {
          restaurant_id: cart.restaurantId,
          items: cart.lines.map((l) => ({ menu_item_id: l.item.id, quantity: l.qty })),
          address_id: selected.id,
          payment_method: method,
          coupon_code: coupon,
          notes,
        },
      })
      // The order now exists server-side, so the cart is done. Online payments open on the order page,
      // where a dismissed or failed payment can always be retried with "Pay now".
      cart.clear()
      if (method === 'COD') toast.ok('Order placed! ')
      nav(`/orders/${order.id}${method === 'ONLINE' ? '?pay=1' : ''}`, { replace: true })
    } catch (e) {
      toast.err((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="container" style={{ marginTop: 26 }}>
      <h1 style={{ fontSize: '2rem' }}>Checkout</h1>
      <p className="muted">Ordering from <b>{cart.restaurantName}</b></p>
      <div className="layout">
        <div className="stack">
          <section className="card">
            <h3>1 · Delivery address</h3>
            <div className="stack">
              {addresses.map((a) => (
                <label key={a.id} className="card flat row" style={{ cursor: 'pointer', borderColor: addrId === a.id ? 'var(--violet)' : undefined }}>
                  <input type="radio" name="addr" checked={addrId === a.id} onChange={() => setAddrId(a.id)} />
                  <span><b>{a.label}</b><br /><span className="muted small">{a.line}</span></span>
                </label>
              ))}
              <label className="card flat row" style={{ cursor: 'pointer', borderColor: addrId === 'new' ? 'var(--violet)' : undefined }}>
                <input type="radio" name="addr" checked={addrId === 'new'} onChange={() => setAddrId('new')} />
                <b>＋ Add a new address</b>
              </label>
              {addrId === 'new' && (
                <div className="card flat">
                  <label className="field">Label
                    <select className="input" value={newAddr.label} onChange={(e) => setNewAddr({ ...newAddr, label: e.target.value })}>
                      <option>Home</option><option>Work</option><option>Other</option>
                    </select>
                  </label>
                  <LocationPicker value={spot} onChange={(p) => { setSpot(p); setExact(null) }} />
                  <label className="field">Flat / building / street / landmark
                    <input className="input" value={newAddr.line} onChange={(e) => setNewAddr({ ...newAddr, line: e.target.value })} placeholder="e.g. Flat 4B, Sunrise Apartments, Lane 3" />
                  </label>
                  <div className="row wrap">
                    <button type="button" className="btn sm ghost" onClick={useMyLocation}> Use my exact location</button>
                    <button type="button" className="btn sm violet" onClick={saveAddress}>Save address</button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="card">
            <h3>2 · Payment</h3>
            <div className="stack">
              {([['ONLINE', ' Pay online', 'UPI, cards, wallets'], ['COD', ' Cash on delivery', 'Pay the rider when your food arrives']] as const).map(([v, t, d]) => (
                <label key={v} className="card flat row" style={{ cursor: 'pointer', borderColor: method === v ? 'var(--violet)' : undefined }}>
                  <input type="radio" name="pay" checked={method === v} onChange={() => setMethod(v)} />
                  <span><b>{t}</b><br /><span className="muted small">{d}</span></span>
                </label>
              ))}
            </div>
            <label className="field" style={{ marginTop: 14 }}>Note for the restaurant (optional)
              <input className="input" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Less spicy, no onions…" />
            </label>
          </section>
        </div>

        <aside className="card sticky">
          <h3>Order summary</h3>
          {cart.lines.map((l) => (
            <div key={l.item.id} className="row between" style={{ marginBottom: 10 }}>
              <span className="grow small"><b>{l.item.name}</b><br />{money(l.item.price_minor * l.qty, cart.currency)}</span>
              <Qty qty={l.qty} onChange={(n) => cart.setQty(l.item.id, n)} />
            </div>
          ))}
          <form className="row" onSubmit={(e) => { e.preventDefault(); setCoupon(couponInput.trim().toUpperCase()) }} style={{ margin: '12px 0' }}>
            <input className="input" style={{ marginTop: 0 }} placeholder="Coupon code" value={couponInput} onChange={(e) => setCouponInput(e.target.value)} aria-label="Coupon code" />
            <button className="btn sm violet" type="submit">Apply</button>
          </form>
          {quoteErr && <p role="alert" style={{ color: 'var(--danger)', fontWeight: 600 }}>{quoteErr}</p>}
          {quote ? (
            <div className="totals">
              <div><span>Items</span><span>{money(quote.subtotal_minor, quote.currency)}</span></div>
              {quote.discount_minor > 0 && <div className="discount"><span>Coupon {quote.coupon_code}</span><span>−{money(quote.discount_minor, quote.currency)}</span></div>}
              <div><span>Delivery ({quote.distance_km} km)</span><span>{money(quote.delivery_fee_minor, quote.currency)}</span></div>
              <div><span>Taxes</span><span>{money(quote.tax_minor, quote.currency)}</span></div>
              <div className="grand"><span>To pay</span><span>{money(quote.total_minor, quote.currency)}</span></div>
              <p className="muted small">⏱ Estimated delivery in about {quote.eta_minutes} minutes</p>
            </div>
          ) : !quoteErr ? <p className="muted small">Choose an address to see the total.</p> : null}
          <button className="btn block" disabled={busy || !quote || !selected} onClick={place}>
            {busy ? 'Placing…' : method === 'ONLINE' ? `Pay ${quote ? money(quote.total_minor, quote.currency) : ''}` : 'Place order'}
          </button>
          {!selected && addrId === 'new' && <p className="muted small">Save your address to continue.</p>}
        </aside>
      </div>
    </div>
  )
}
