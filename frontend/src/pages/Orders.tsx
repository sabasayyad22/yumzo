import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, getSession, wsUrl } from '../api'
import { Empty, Loading, StatusBadge, Tracker, VegDot } from '../components'
import { usePay } from '../pay'
import { useAuth, useCart, useToast } from '../state'
import type { Order, RestaurantDetail } from '../types'
import { mapsLink, money, STATUS_LABEL, timeAgo } from '../util'

function useReorder() {
  const cart = useCart()
  const toast = useToast()
  const nav = useNavigate()
  return async (o: Order) => {
    try {
      const r = await api<RestaurantDetail>(`/restaurants/${o.restaurant.id}`)
      const lines = o.items
        .map((i) => ({ item: r.menu.find((m) => m.id === i.menu_item_id), qty: i.quantity }))
        .filter((l): l is { item: RestaurantDetail['menu'][number]; qty: number } => !!l.item && l.item.available)
      if (!lines.length) return toast.err('Those dishes are no longer available')
      cart.replaceWith({ id: r.id, name: r.name, currency: r.currency }, lines)
      if (lines.length < o.items.length) toast.ok('Some items were unavailable and were skipped')
      nav('/checkout')
    } catch (e) {
      toast.err((e as Error).message)
    }
  }
}

export function Orders() {
  const [orders, setOrders] = useState<Order[] | null>(null)
  const [error, setError] = useState('')
  const reorder = useReorder()

  useEffect(() => {
    const load = () => api<Order[]>('/orders').then(setOrders).catch((e) => setError(e.message))
    load()
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [])

  return (
    <div className="container" style={{ marginTop: 26 }}>
      <h1 style={{ fontSize: '2rem' }}>My orders</h1>
      {error && <div className="card" role="alert"> {error}</div>}
      {!orders && !error && <Loading rows={3} />}
      {orders && orders.length === 0 && (
        <Empty icon="" title="No orders yet">
          <p>Your future favourites will show up here.</p>
          <Link className="btn" to="/">Find something tasty</Link>
        </Empty>
      )}
      <div className="stack">
        {orders?.map((o) => (
          <div key={o.id} className="card row wrap">
            <div className="yumzo-mark" aria-hidden="true">Y</div>
            <div className="grow">
              <div className="row wrap"><b>{o.restaurant.name}</b><StatusBadge status={o.status} /></div>
              <div className="muted small">{o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</div>
              <div className="muted small">#{o.id} · {timeAgo(o.created_at)} · {money(o.total_minor, o.currency)}</div>
            </div>
            <div className="row">
              {['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status) && <button className="btn sm ghost" onClick={() => reorder(o)}>Reorder</button>}
              <Link className="btn sm violet" to={`/orders/${o.id}`}>{['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status) ? 'Details' : 'Track'}</Link>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function OrderTrack() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const { user } = useAuth()
  const toast = useToast()
  const reorder = useReorder()
  const [o, setO] = useState<Order | null>(null)
  const [error, setError] = useState('')
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [receiptVisible, setReceiptVisible] = useState(false)
  const autoPaid = useRef(false)

  const load = useCallback(() => api<Order>(`/orders/${id}`).then((fresh) => { setO(fresh); return fresh }).catch((e) => { setError(e.message); throw e }), [id])
  const { pay, modal } = usePay(async () => {
    await load().catch(() => undefined)
    setReceiptVisible(true)
  })

  useEffect(() => {
    load()
    const poll = setInterval(load, 10000)
    // Live updates: the server pings us on every status change; we then refetch securely over REST.
    let ws: WebSocket | null = null
    const token = getSession()?.access
    if (token) {
      try {
        ws = new WebSocket(`${wsUrl(`/ws/orders/${id}`)}?token=${encodeURIComponent(token)}`)
        ws.onmessage = () => void load()
      } catch {
        /* polling still works */
      }
    }
    return () => {
      clearInterval(poll)
      ws?.close()
    }
  }, [id, load])

  const isCustomer = user?.role === 'customer'
  useEffect(() => {
    if (o && params.get('pay') && !autoPaid.current) {
      autoPaid.current = true
      setParams({}, { replace: true })
      if (o.status === 'PENDING_PAYMENT' && isCustomer) void pay(o.id)
    }
  }, [o, params, isCustomer, pay, setParams])

  if (error) return <div className="container"><Empty icon="" title={error}><Link className="btn" to="/">Home</Link></Empty></div>
  if (!o) return <div className="container" style={{ marginTop: 30 }}><div className="skeleton" /></div>

  const finished = ['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status)
  const failed = ['CANCELLED', 'REJECTED'].includes(o.status)

  async function cancel() {
    if (!window.confirm('Cancel this order?')) return
    try {
      await api(`/orders/${o!.id}/cancel`, { method: 'POST' })
      toast.ok(o!.payment_status === 'PAID' ? 'Order cancelled — your refund has been initiated' : 'Order cancelled')
      load()
    } catch (e) {
      toast.err((e as Error).message)
    }
  }
  async function review() {
    try {
      await api(`/orders/${o!.id}/review`, { body: { rating, comment } })
      toast.ok('Thanks for the feedback! ')
      load()
    } catch (e) {
      toast.err((e as Error).message)
    }
  }

  return (
    <div className="container" style={{ marginTop: 26, maxWidth: 860 }}>
      {receiptVisible && <div className="receipt-stage" role="dialog" aria-label="Payment receipt">
        <div className="receipt-paper">
          <div className="receipt-topline"><span>YUMZO</span><span>PAYMENT RECEIPT</span></div>
          <div className="receipt-check"></div>
          <h2>Payment received</h2>
          <p className="receipt-sub">Thank you. Your order is confirmed.</p>
          <div className="receipt-total-label">TOTAL PAID</div>
          <div className="receipt-total">{money(o.total_minor, o.currency)}</div>
          <div className="receipt-rule" />
          <div className="receipt-row"><span>Receipt number</span><b>YZ-{String(o.id).padStart(6, '0')}</b></div>
          <div className="receipt-row"><span>Order number</span><b>#{o.id}</b></div>
          <div className="receipt-row"><span>Restaurant</span><b>{o.restaurant.name}</b></div>
          <div className="receipt-row"><span>Payment method</span><b>{o.payment_method === 'ONLINE' ? 'Online payment' : 'Cash on delivery'}</b></div>
          <div className="receipt-row"><span>Payment status</span><b className="receipt-paid">PAID</b></div>
          <div className="receipt-rule" />
          {o.items.map((item, index) => <div className="receipt-row" key={`${item.menu_item_id}-${index}`}><span>{item.quantity} × {item.name}</span><b>{money(item.price_minor * item.quantity, o.currency)}</b></div>)}
          <div className="receipt-row"><span>Delivery</span><b>{money(o.delivery_fee_minor, o.currency)}</b></div>
          <div className="receipt-row"><span>Taxes</span><b>{money(o.tax_minor, o.currency)}</b></div>
          {o.discount_minor > 0 && <div className="receipt-row"><span>Discount</span><b>−{money(o.discount_minor, o.currency)}</b></div>}
          <div className="receipt-rule" />
          <div className="receipt-footer">MADE WITH CARE. DELIVERED WITH LOVE.</div>
          <div className="receipt-actions"><button className="btn violet" onClick={() => window.print()}>Print receipt</button><button className="btn ghost" onClick={() => setReceiptVisible(false)}>Continue to order</button></div>
        </div>
      </div>}
      <Link to={isCustomer ? '/orders' : '/'} className="small">← Back</Link>
      <div className="card" style={{ margin: '12px 0 20px' }}>
        <div className="row between wrap">
          <div>
            <h1 style={{ fontSize: '1.8rem', marginBottom: 2 }}>{o.restaurant.name}</h1>
            <div className="muted small">Order #{o.id} · {timeAgo(o.created_at)}</div>
          </div>
          <StatusBadge status={o.status} />
        </div>

        {!failed && o.status !== 'PENDING_PAYMENT' && <Tracker status={o.status} />}
        {!finished && o.status !== 'PENDING_PAYMENT' && <p className="muted" style={{ textAlign: 'center' }}>Arriving in about {o.eta_minutes} minutes</p>}
        {o.status === 'DELIVERED' && <p style={{ textAlign: 'center', fontWeight: 700 }}> Delivered — enjoy your meal!</p>}
        {failed && <p style={{ color: 'var(--danger)', fontWeight: 700 }}>{STATUS_LABEL[o.status]}.{o.payment_status === 'REFUNDED' && ' Your payment has been refunded.'}</p>}

        {o.status === 'PENDING_PAYMENT' && isCustomer && (
          <div className="card flat" style={{ background: '#fff8e0', marginTop: 14 }}>
            <b>Complete your payment to confirm this order.</b>
            <p className="muted small">The restaurant will only see it once payment is done.{o.payment_status === 'FAILED' && ' Your last attempt failed — please try again.'}</p>
            <div className="row">
              <button className="btn" onClick={() => pay(o.id)}>Pay {money(o.total_minor, o.currency)}</button>
              <button className="btn danger sm" onClick={cancel}>Cancel order</button>
            </div>
          </div>
        )}

        {o.delivery_otp && isCustomer && o.status !== 'PENDING_PAYMENT' && (
          <div className="card flat row between wrap" style={{ marginTop: 14 }}>
            <div><b>Delivery code</b><div className="muted small">Share this with your rider only when your food arrives.</div></div>
            <span className="otp" aria-label={`Delivery code ${o.delivery_otp.split('').join(' ')}`}>{o.delivery_otp.split('').map((d, i) => <b key={i}>{d}</b>)}</span>
          </div>
        )}
        {o.rider && !finished && (
          <p> <b>{o.rider.name}</b> is your delivery partner{o.rider.phone && <> · <a href={`tel:${o.rider.phone}`}>{o.rider.phone}</a></>}</p>
        )}
      </div>

      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3>Items</h3>
          {o.items.map((i, k) => (
            <div key={k} className="row between small" style={{ padding: '4px 0' }}>
              <span className="row" style={{ gap: 8 }}><VegDot veg={i.is_veg} />{i.quantity} × {i.name}</span>
              <span>{money(i.price_minor * i.quantity, o.currency)}</span>
            </div>
          ))}
          <div className="totals" style={{ marginTop: 10 }}>
            <div><span>Items</span><span>{money(o.subtotal_minor, o.currency)}</span></div>
            {o.discount_minor > 0 && <div className="discount"><span>Coupon {o.coupon_code}</span><span>−{money(o.discount_minor, o.currency)}</span></div>}
            <div><span>Delivery</span><span>{money(o.delivery_fee_minor, o.currency)}</span></div>
            <div><span>Taxes</span><span>{money(o.tax_minor, o.currency)}</span></div>
            <div className="grand"><span>Total</span><span>{money(o.total_minor, o.currency)}</span></div>
          </div>
          <p className="small muted">
            {o.payment_method === 'COD' ? ' Cash on delivery' : ' Online'} · Payment: <b>{o.payment_status.toLowerCase()}</b>
          </p>
          {o.notes && <p className="small"> {o.notes}</p>}
        </div>

        <div className="stack">
          <div className="card">
            <h3>Delivering to</h3>
            <p className="small">{o.address_line}<br /><a href={mapsLink(o.address_lat, o.address_lng)} target="_blank" rel="noreferrer">View on map ↗</a></p>
            <h3>From</h3>
            <p className="small">{o.restaurant.address || o.restaurant.area}<br /><a href={mapsLink(o.restaurant.lat, o.restaurant.lng)} target="_blank" rel="noreferrer">View on map ↗</a></p>
          </div>
          <div className="card">
            <h3>Timeline</h3>
            <ul className="timeline">
              {[...o.events].reverse().map((e, i) => (
                <li key={i}><div><b>{STATUS_LABEL[e.status] ?? e.status}</b><div className="muted small">{e.note} · {timeAgo(e.at)}</div></div></li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {isCustomer && (
        <div className="row wrap" style={{ marginTop: 18 }}>
          {['PLACED'].includes(o.status) && <button className="btn danger" onClick={cancel}>Cancel order</button>}
          {finished && <button className="btn" onClick={() => reorder(o)}>Order again</button>}
        </div>
      )}

      {isCustomer && o.status === 'DELIVERED' && !o.reviewed && (
        <div className="card" style={{ marginTop: 18 }}>
          <h3>How was your meal?</h3>
          <div className="stars" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={n <= rating ? 'on' : ''} onClick={() => setRating(n)}></button>
            ))}
          </div>
          <label className="field">Comment (optional)<input className="input" maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
          <button className="btn" disabled={!rating} onClick={review}>Submit review</button>
        </div>
      )}
      {modal}
    </div>
  )
}
