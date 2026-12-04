import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { Empty, StatusBadge, VegDot } from '../components'
import { LocationPicker } from '../location'
import { useGeo, useToast } from '../state'
import type { MenuItem, Order, Place, Restaurant } from '../types'
import { money, timeAgo } from '../util'

function beep() {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.connect(g)
    g.connect(ctx.destination)
    o.frequency.value = 880
    g.gain.setValueAtTime(0.15, ctx.currentTime)
    o.start()
    o.stop(ctx.currentTime + 0.25)
  } catch {
    /* audio blocked until user interacts – fine */
  }
}

export default function Owner() {
  const toast = useToast()
  const [list, setList] = useState<Restaurant[] | null>(null)
  const [rid, setRid] = useState<number | null>(null)
  const [tab, setTab] = useState<'orders' | 'menu' | 'settings'>('orders')

  const load = useCallback(() => api<Restaurant[]>('/owner/restaurants').then((l) => { setList(l); setRid((c) => c ?? l[0]?.id ?? null) }).catch((e) => toast.err(e.message)), [toast])
  useEffect(() => { void load() }, [load])

  if (!list) return <div className="container" style={{ marginTop: 30 }}><div className="skeleton" /></div>
  const r = list.find((x) => x.id === rid)
  if (!r) return <CreateRestaurant onDone={(x) => { setRid(x.id); void load() }} />

  return (
    <div className="container" style={{ marginTop: 26 }}>
      <div className="row between wrap">
        <div>
          <h1 style={{ fontSize: '2rem', marginBottom: 2 }}>{r.emoji} {r.name}</h1>
          <span className={`badge ${r.is_open ? 'good' : 'bad'}`}>{r.is_open ? 'Open for orders' : 'Closed'}</span>{' '}
          {!r.is_approved && <span className="badge warn">Awaiting admin approval</span>}
        </div>
        {list.length > 1 && (
          <select className="input" style={{ width: 'auto' }} value={r.id} onChange={(e) => setRid(+e.target.value)} aria-label="Restaurant">
            {list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        )}
      </div>
      {!r.is_approved && <div className="card" style={{ margin: '14px 0', background: '#fff8e0' }}>Your restaurant is not visible to customers yet. An admin needs to approve it first — you can prepare your menu meanwhile.</div>}
      <div className="tabs" style={{ marginTop: 18 }} role="tablist">
        {(['orders', 'menu', 'settings'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </div>
      {tab === 'orders' && <OrdersTab rid={r.id} />}
      {tab === 'menu' && <MenuTab rid={r.id} currency={r.currency} />}
      {tab === 'settings' && <SettingsTab r={r} onSaved={load} />}
    </div>
  )
}

function OrdersTab({ rid }: { rid: number }) {
  const toast = useToast()
  const [scope, setScope] = useState<'active' | 'all'>('active')
  const [orders, setOrders] = useState<Order[] | null>(null)
  const seen = useRef<number | null>(null)

  const load = useCallback(async () => {
    try {
      const o = await api<Order[]>(`/owner/restaurants/${rid}/orders?scope=${scope}`)
      const placed = o.filter((x) => x.status === 'PLACED').length
      if (seen.current !== null && placed > seen.current) beep()
      seen.current = placed
      setOrders(o)
    } catch (e) {
      toast.err((e as Error).message)
    }
  }, [rid, scope, toast])
  useEffect(() => {
    seen.current = null
    void load()
    const t = setInterval(load, 8000)
    return () => clearInterval(t)
  }, [load])

  async function act(id: number, action: string) {
    try {
      await api(`/owner/orders/${id}/${action}`, { method: 'POST' })
      void load()
    } catch (e) {
      toast.err((e as Error).message)
    }
  }

  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}>
        <button className={`chip ${scope === 'active' ? 'on' : ''}`} onClick={() => setScope('active')}>Live orders</button>
        <button className={`chip ${scope === 'all' ? 'on' : ''}`} onClick={() => setScope('all')}>History</button>
        <span className="muted small">Refreshes automatically · you’ll hear a ping for new orders</span>
      </div>
      {orders?.length === 0 && <Empty icon="" title="No orders here yet">New orders appear instantly.</Empty>}
      <div className="stack">
        {orders?.map((o) => (
          <div key={o.id} className="card">
            <div className="row between wrap">
              <div><b>#{o.id}</b> · {o.customer.name} <span className="muted small">· {timeAgo(o.created_at)}</span></div>
              <div className="row"><StatusBadge status={o.status} /><span className="badge">{o.payment_method === 'COD' ? 'Cash on delivery' : 'Paid online'}</span></div>
            </div>
            <div style={{ margin: '10px 0' }}>
              {o.items.map((i, k) => (
                <div key={k} className="row small" style={{ gap: 8 }}><VegDot veg={i.is_veg} /><b>{i.quantity} ×</b> {i.name}{i.note && <em className="muted"> — {i.note}</em>}</div>
              ))}
              {o.notes && <p className="small"> {o.notes}</p>}
            </div>
            <div className="row between wrap">
              <b>{money(o.total_minor, o.currency)}</b>
              <span className="muted small">{o.rider ? ` ${o.rider.name}` : 'Rider not assigned yet'}</span>
              <div className="row">
                {o.status === 'PLACED' && (<><button className="btn sm danger" onClick={() => act(o.id, 'reject')}>Decline</button><button className="btn sm" onClick={() => act(o.id, 'accept')}>Accept</button></>)}
                {o.status === 'ACCEPTED' && <button className="btn sm violet" onClick={() => act(o.id, 'preparing')}>Start preparing</button>}
                {o.status === 'PREPARING' && <button className="btn sm violet" onClick={() => act(o.id, 'ready')}>Mark ready</button>}
                {o.status === 'READY' && <span className="badge warn">Waiting for pickup</span>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

function MenuTab({ rid, currency }: { rid: number; currency: string }) {
  const toast = useToast()
  const [items, setItems] = useState<MenuItem[]>([])
  const [f, setF] = useState({ category: 'Mains', name: '', description: '', price: '', is_veg: true })
  const load = useCallback(() => api<MenuItem[]>(`/owner/restaurants/${rid}/menu`).then(setItems).catch((e) => toast.err(e.message)), [rid, toast])
  useEffect(() => { void load() }, [load])

  const patch = async (id: number, body: object) => {
    try { await api(`/owner/restaurants/${rid}/menu/${id}`, { method: 'PATCH', body }); void load() } catch (e) { toast.err((e as Error).message) }
  }
  async function add() {
    const price = Math.round(parseFloat(f.price) * 100)
    if (!f.name.trim() || !(price > 0)) return toast.err('Enter a dish name and a valid price')
    try {
      await api(`/owner/restaurants/${rid}/menu`, { body: { category: f.category, name: f.name.trim(), description: f.description, price_minor: price, is_veg: f.is_veg } })
      setF({ ...f, name: '', description: '', price: '' })
      void load()
    } catch (e) { toast.err((e as Error).message) }
  }

  return (
    <>
      <div className="card" style={{ marginBottom: 18 }}>
        <h3>Add a dish</h3>
        <div className="grid2">
          <label className="field">Dish name<input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="field">Category<input className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></label>
          <label className="field">Price ({currency})<input className="input" type="number" min="1" step="1" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
          <label className="field">Description<input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        </div>
        <div className="row">
          <button className={`chip ${f.is_veg ? 'on' : ''}`} onClick={() => setF({ ...f, is_veg: !f.is_veg })} aria-pressed={f.is_veg}> Vegetarian</button>
          <button className="btn sm violet" onClick={add}>Add to menu</button>
        </div>
      </div>
      <div className="card scroll-x">
        <table className="t">
          <thead><tr><th>Dish</th><th>Category</th><th>Price ({currency})</th><th>Available</th><th /></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td><span className="row" style={{ gap: 8 }}><VegDot veg={i.is_veg} />{i.name}</span></td>
                <td className="muted">{i.category}</td>
                <td>
                  <input className="input" style={{ width: 90, marginTop: 0 }} type="number" min="1" defaultValue={i.price_minor / 100} aria-label={`Price of ${i.name}`}
                    onBlur={(e) => { const p = Math.round(parseFloat(e.target.value) * 100); if (p > 0 && p !== i.price_minor) void patch(i.id, { price_minor: p }) }} />
                </td>
                <td><input type="checkbox" checked={i.available} aria-label={`${i.name} available`} onChange={(e) => patch(i.id, { available: e.target.checked })} /></td>
                <td><button className="btn sm danger" onClick={async () => { if (window.confirm(`Delete ${i.name}?`)) { await api(`/owner/restaurants/${rid}/menu/${i.id}`, { method: 'DELETE' }).catch((e) => toast.err(e.message)); void load() } }}>Delete</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && <p className="muted">No dishes yet — add your first one above.</p>}
      </div>
    </>
  )
}

function SettingsTab({ r, onSaved }: { r: Restaurant; onSaved: () => void }) {
  const toast = useToast()
  const [prep, setPrep] = useState(r.prep_minutes)
  const [min, setMin] = useState(r.min_order_minor / 100)
  const save = async (body: object) => {
    try { await api(`/owner/restaurants/${r.id}`, { method: 'PATCH', body }); toast.ok('Saved'); onSaved() } catch (e) { toast.err((e as Error).message) }
  }
  return (
    <div className="card" style={{ maxWidth: 520 }}>
      <div className="row between"><div><b>Accepting orders</b><div className="muted small">Turn off when you’re closed or too busy.</div></div>
        <button className={`btn sm ${r.is_open ? '' : 'violet'}`} onClick={() => save({ is_open: !r.is_open })}>{r.is_open ? 'Go offline' : 'Go online'}</button></div>
      <hr style={{ border: 0, borderTop: '1px dashed var(--line)', margin: '16px 0' }} />
      <div className="grid2">
        <label className="field">Prep time (minutes)<input className="input" type="number" min={5} max={120} value={prep} onChange={(e) => setPrep(+e.target.value)} /></label>
        <label className="field">Minimum order ({r.currency})<input className="input" type="number" min={0} value={min} onChange={(e) => setMin(+e.target.value)} /></label>
      </div>
      <button className="btn" onClick={() => save({ prep_minutes: prep, min_order_minor: Math.round(min * 100) })}>Save settings</button>
    </div>
  )
}

function CreateRestaurant({ onDone }: { onDone: (r: Restaurant) => void }) {
  const toast = useToast()
  const { loc } = useGeo()
  const [f, setF] = useState({ name: '', address: '', cuisines: '', phone: '', fssai: '', veg_only: false, emoji: '' })
  const [spot, setSpot] = useState<Place | null>(null)
  useEffect(() => {
    if (loc && !spot) setSpot({ country_code: loc.country_code, city: loc.city, area: '', lat: 0, lng: 0 })
  }, [loc, spot])
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!spot || !spot.area) return toast.err('Choose your restaurant’s neighbourhood')
    try {
      onDone(await api<Restaurant>('/owner/restaurants', { body: { ...f, country_code: spot.country_code, city: spot.city, area: spot.area, lat: spot.lat, lng: spot.lng } }))
      toast.ok('Restaurant created. It will go live after admin approval.')
    } catch (x) { toast.err((x as Error).message) }
  }
  return (
    <div className="container" style={{ maxWidth: 560, marginTop: 30 }}>
      <form className="card" onSubmit={submit}>
        <h2>List your restaurant </h2>
        <label className="field">Restaurant name<input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <LocationPicker value={spot} onChange={setSpot} />
        <label className="field">Cuisines (comma separated)<input className="input" value={f.cuisines} onChange={(e) => setF({ ...f, cuisines: e.target.value })} placeholder="North Indian, Chinese" /></label>
        <label className="field">Full address<input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
        <div className="grid2">
          <label className="field">Phone<input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
          <label className="field">Food licence no. (e.g. FSSAI)<input className="input" value={f.fssai} onChange={(e) => setF({ ...f, fssai: e.target.value })} /></label>
        </div>
        <label className="row small" style={{ marginBottom: 14 }}><input type="checkbox" checked={f.veg_only} onChange={(e) => setF({ ...f, veg_only: e.target.checked })} /> Pure vegetarian</label>
        <button className="btn block">Create restaurant</button>
      </form>
    </div>
  )
}
