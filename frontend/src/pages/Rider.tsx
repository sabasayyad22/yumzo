import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { Empty, StatusBadge } from '../components'
import { LocationPicker } from '../location'
import { useToast } from '../state'
import type { Order, Place } from '../types'
import { mapsLink, money } from '../util'

interface Me { is_online: boolean; lat: number | null; lng: number | null; deliveries: number; earnings: { currency: string; amount_minor: number }[] }

function getPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { timeout: 6000 },
    )
  })
}

export default function Rider() {
  const toast = useToast()
  const [me, setMe] = useState<Me | null>(null)
  const [active, setActive] = useState<Order[]>([])
  const [avail, setAvail] = useState<Order[]>([])
  const [history, setHistory] = useState<Order[]>([])
  const [tab, setTab] = useState<'now' | 'history'>('now')
  const [otp, setOtp] = useState('')
  const [area, setArea] = useState<Place | null>(null)
  const [needArea, setNeedArea] = useState(false)

  const load = useCallback(async () => {
    try {
      const [m, a, av] = await Promise.all([api<Me>('/rider/me'), api<Order[]>('/rider/orders'), api<Order[]>('/rider/available')])
      setMe(m); setActive(a); setAvail(av)
    } catch (e) { toast.err((e as Error).message) }
  }, [toast])

  useEffect(() => {
    void load()
    const t = setInterval(load, 8000)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    if (tab === 'history') api<Order[]>('/rider/orders?scope=all').then((o) => setHistory(o.filter((x) => x.status === 'DELIVERED'))).catch(() => {})
  }, [tab])

  // keep the server's idea of our position fresh while online
  useEffect(() => {
    if (!me?.is_online) return
    const t = setInterval(async () => { const p = (await getPosition()) ?? (area && area.lat ? { lat: area.lat, lng: area.lng } : null); if (p) api('/rider/location', { body: p }).catch(() => {}) }, 30000)
    return () => clearInterval(t)
  }, [me?.is_online, area])

  async function toggle() {
    const next = !me?.is_online
    let pos: { lat?: number; lng?: number } = {}
    if (next) {
      const p = (await getPosition()) ?? (area && area.lat ? { lat: area.lat, lng: area.lng } : null)
      if (!p) { setNeedArea(true); return toast.err('Share your location or choose your working area first') }
      pos = p
    }
    try { await api('/rider/presence', { body: { is_online: next, ...pos } }); toast.ok(next ? 'You’re online — orders will find you' : 'You’re offline'); void load() } catch (e) { toast.err((e as Error).message) }
  }
  async function act(id: number, path: string, body?: object) {
    try { await api(`/rider/orders/${id}/${path}`, { method: 'POST', body }); setOtp(''); void load() } catch (e) { toast.err((e as Error).message) }
  }

  if (!me) return <div className="container" style={{ marginTop: 30 }}><div className="skeleton" /></div>
  const cur = active[0]

  return (
    <div className="container" style={{ marginTop: 26, maxWidth: 820 }}>
      <div className="row between wrap">
        <h1 style={{ fontSize: '2rem' }}> Deliveries</h1>
        <button className={`btn ${me.is_online ? 'danger' : ''}`} onClick={toggle}>{me.is_online ? 'Go offline' : 'Go online'}</button>
      </div>
      {(needArea || !me.is_online) && (
        <div className="card" style={{ marginBottom: 14 }}>
          <b>Your working area</b>
          <p className="muted small">Used if your device can’t share its location. Orders are only offered within range of it.</p>
          <LocationPicker value={area} onChange={setArea} />
        </div>
      )}
      <div className="statgrid">
        <div className="stat"><span className="muted small">Status</span><b>{me.is_online ? 'Online' : 'Offline'}</b></div>
        <div className="stat"><span className="muted small">Deliveries</span><b>{me.deliveries}</b></div>
        <div className="stat"><span className="muted small">Delivery earnings</span><b>{me.earnings.length ? me.earnings.map((e) => money(e.amount_minor, e.currency)).join(' · ') : '—'}</b></div>
      </div>
      <div className="tabs">
        <button className={`tab ${tab === 'now' ? 'on' : ''}`} onClick={() => setTab('now')}>Now</button>
        <button className={`tab ${tab === 'history' ? 'on' : ''}`} onClick={() => setTab('history')}>History</button>
      </div>

      {tab === 'now' && (
        <>
          {cur ? (
            <div className="card" style={{ borderColor: 'var(--violet)' }}>
              <div className="row between wrap"><h3>Order #{cur.id}</h3><StatusBadge status={cur.status} /></div>
              <p><b>1 · Pick up</b> from <b>{cur.restaurant.name}</b><br /><span className="muted small">{cur.restaurant.address || cur.restaurant.area}</span> · <a href={mapsLink(cur.restaurant.lat, cur.restaurant.lng)} target="_blank" rel="noreferrer">Navigate ↗</a></p>
              <p><b>2 · Deliver</b> to {cur.customer.name}{cur.customer.phone && <> · <a href={`tel:${cur.customer.phone}`}>{cur.customer.phone}</a></>}<br /><span className="muted small">{cur.address_line}</span> · <a href={mapsLink(cur.address_lat, cur.address_lng)} target="_blank" rel="noreferrer">Navigate ↗</a></p>
              <p className="small">{cur.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</p>
              {cur.payment_method === 'COD' && <div className="badge warn" style={{ marginBottom: 10 }}>Collect {money(cur.total_minor, cur.currency)} cash</div>}
              {['ACCEPTED', 'PREPARING'].includes(cur.status) && <p className="muted"> The kitchen is still preparing this order. We’ll update you when it’s ready.</p>}
              {cur.status === 'READY' && <button className="btn block" onClick={() => act(cur.id, 'pickup')}>I’ve picked up the order</button>}
              {cur.status === 'PICKED_UP' && (
                <div className="row wrap">
                  <input className="input" style={{ width: 170, marginTop: 0 }} inputMode="numeric" maxLength={4} placeholder="4-digit code" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} aria-label="Customer delivery code" />
                  <button className="btn grow" disabled={otp.length !== 4} onClick={() => act(cur.id, 'deliver', { otp })}>Complete delivery</button>
                </div>
              )}
            </div>
          ) : (
            <h3>Available nearby</h3>
          )}
          {!cur && !me.is_online && <Empty icon="" title="You’re offline">Go online to receive deliveries.</Empty>}
          {!cur && me.is_online && avail.length === 0 && <Empty icon="" title="Waiting for orders…">New deliveries will appear here and are auto-assigned when possible.</Empty>}
          {!cur && me.is_online && (
            <div className="stack">
              {avail.map((o) => (
                <div key={o.id} className="card row wrap">
                  <div className="grow"><b>{o.restaurant.name}</b> → {o.distance_km} km<div className="muted small">{o.address_line}{o.pickup_distance_km !== undefined && ` · ${o.pickup_distance_km} km to pickup`}</div></div>
                  <b>{money(o.delivery_fee_minor, o.currency)}</b>
                  <button className="btn sm" onClick={() => act(o.id, 'claim')}>Accept</button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'history' && (
        <div className="stack">
          {history.length === 0 && <Empty icon="" title="No completed deliveries yet" />}
          {history.map((o) => (
            <div key={o.id} className="card row between"><span>#{o.id} · {o.restaurant.name}</span><b>{money(o.delivery_fee_minor, o.currency)}</b></div>
          ))}
        </div>
      )}
    </div>
  )
}
