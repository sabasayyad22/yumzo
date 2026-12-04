import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { StatusBadge } from '../components'
import { useToast } from '../state'
import type { Order, Restaurant, User } from '../types'
import { flag, money } from '../util'

interface Stats {
  orders_total: number
  orders_by_status: Record<string, number>
  revenue: { currency: string; revenue_minor: number }[]
  customers: number
  riders: number
  restaurants: number
  pending_restaurants: number
  top_restaurants: { name: string; currency: string; orders: number; revenue_minor: number }[]
}
interface CouponRow { id: number; country_code: number | null; code: string; percent: number; max_discount_minor: number; min_order_minor: number; active: boolean }
interface AdminMarket { country_code: number; name: string; currency: string; tax_percent: number; base_fee_minor: number; per_km_minor: number; free_km: number; max_km: number }
type Tab = 'overview' | 'restaurants' | 'markets' | 'orders' | 'users' | 'coupons' | 'import'

export default function Admin() {
  const [tab, setTab] = useState<Tab>('overview')
  const tabs: Tab[] = ['overview', 'restaurants', 'markets', 'orders', 'users', 'coupons', 'import']
  return (
    <div className="container" style={{ marginTop: 26 }}>
      <h1 style={{ fontSize: '2rem' }}>Admin console</h1>
      <div className="tabs" role="tablist">
        {tabs.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'restaurants' && <Restaurants />}
      {tab === 'markets' && <Markets />}
      {tab === 'orders' && <Orders />}
      {tab === 'users' && <Users />}
      {tab === 'coupons' && <Coupons />}
      {tab === 'import' && <Import />}
    </div>
  )
}

function Overview() {
  const [s, setS] = useState<Stats | null>(null)
  useEffect(() => { api<Stats>('/admin/stats').then(setS).catch(() => {}) }, [])
  if (!s) return <div className="skeleton" />
  const max = Math.max(1, ...s.top_restaurants.map((r) => r.orders))
  return (
    <>
      <div className="statgrid">
        <div className="stat"><span className="muted small">Orders</span><b>{s.orders_total}</b></div>
        <div className="stat"><span className="muted small">Revenue (delivered)</span><b>{s.revenue.length ? s.revenue.map((r) => money(r.revenue_minor, r.currency)).join(' · ') : '—'}</b></div>
        <div className="stat"><span className="muted small">Restaurants</span><b>{s.restaurants}</b></div>
        <div className="stat"><span className="muted small">Awaiting approval</span><b>{s.pending_restaurants}</b></div>
        <div className="stat"><span className="muted small">Customers</span><b>{s.customers}</b></div>
        <div className="stat"><span className="muted small">Riders</span><b>{s.riders}</b></div>
      </div>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3>Top restaurants</h3>
          {s.top_restaurants.length === 0 && <p className="muted">No delivered orders yet.</p>}
          {s.top_restaurants.map((r) => (
            <div key={r.name} style={{ marginBottom: 10 }}>
              <div className="row between small"><b>{r.name}</b><span>{r.orders} orders · {money(r.revenue_minor, r.currency)}</span></div>
              <div style={{ background: 'var(--violet-100)', borderRadius: 8, height: 10 }}><div style={{ width: `${(r.orders / max) * 100}%`, background: 'var(--violet)', height: 10, borderRadius: 8 }} /></div>
            </div>
          ))}
        </div>
        <div className="card">
          <h3>Orders by status</h3>
          <div className="row wrap">{Object.entries(s.orders_by_status).map(([k, v]) => <span key={k} className="row" style={{ gap: 6 }}><StatusBadge status={k} /> <b>{v}</b></span>)}</div>
        </div>
      </div>
    </>
  )
}

function Restaurants() {
  const toast = useToast()
  const [rows, setRows] = useState<Restaurant[]>([])
  const [total, setTotal] = useState(0)
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => { const t = setTimeout(() => setDq(q), 300); return () => clearTimeout(t) }, [q])
  const fetchPage = useCallback(
    (offset: number) => {
      const p = new URLSearchParams({ q: dq, limit: '30', offset: String(offset) })
      if (pending) p.set('pending', 'true')
      return api<{ total: number; items: Restaurant[] }>(`/admin/restaurants?${p}`)
        .then((r) => { setTotal(r.total); setRows((cur) => (offset === 0 ? r.items : [...cur, ...r.items])) })
        .catch((e) => toast.err(e.message))
    },
    [dq, pending, toast],
  )
  useEffect(() => { void fetchPage(0) }, [fetchPage])
  const approve = async (id: number, approved: boolean) => {
    await api(`/admin/restaurants/${id}/approve?approved=${approved}`, { method: 'POST' }).catch((e) => toast.err(e.message))
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, is_approved: approved } : r)))
  }
  return (
    <>
      <div className="row wrap" style={{ marginBottom: 12 }}>
        <input className="input" style={{ width: 260, marginTop: 0 }} placeholder="Search name, city or area" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search restaurants" />
        <button className={`chip ${pending ? 'on' : ''}`} aria-pressed={pending} onClick={() => setPending(!pending)}>Awaiting approval</button>
        <span className="muted small">{total.toLocaleString()} restaurants</span>
      </div>
      <div className="card scroll-x">
        <table className="t">
          <thead><tr><th>Restaurant</th><th>Location</th><th>Source</th><th>Ordering</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td>{r.emoji} <b>{r.name}</b></td>
              <td>{flag(r.country_code)} {r.area}, {r.city}</td>
              <td className="muted">{r.source || 'manual'}</td>
              <td>{r.accepts_orders ? <span className="badge good">On</span> : <span className="badge">Listing only</span>}</td>
              <td><span className={`badge ${r.is_approved ? 'good' : 'warn'}`}>{r.is_approved ? 'Live' : 'Pending'}</span></td>
              <td><button className={`btn sm ${r.is_approved ? 'danger' : ''}`} onClick={() => approve(r.id, !r.is_approved)}>{r.is_approved ? 'Suspend' : 'Approve'}</button></td>
            </tr>
          ))}</tbody>
        </table>
        {rows.length === 0 && <p className="muted">No restaurants match.</p>}
      </div>
      {rows.length < total && <div style={{ textAlign: 'center', marginTop: 16 }}><button className="btn violet" onClick={() => fetchPage(rows.length)}>Show more</button></div>}
    </>
  )
}

function Markets() {
  const toast = useToast()
  const [rows, setRows] = useState<AdminMarket[]>([])
  const load = useCallback(() => api<AdminMarket[]>('/admin/markets').then(setRows).catch((e) => toast.err(e.message)), [toast])
  useEffect(() => { void load() }, [load])
  async function save(m: AdminMarket) {
    try {
      await api(`/admin/markets/${m.country_code}`, { method: 'PATCH', body: { tax_percent: m.tax_percent, base_fee_minor: m.base_fee_minor, per_km_minor: m.per_km_minor, free_km: m.free_km, max_km: m.max_km } })
      toast.ok(`${m.name} saved`)
    } catch (e) { toast.err((e as Error).message) }
  }
  async function ordering(m: AdminMarket, enabled: boolean) {
    if (enabled && !window.confirm(`Allow ordering from imported restaurants in ${m.name}? Restaurants without a real menu get an illustrative sample menu.`)) return
    try {
      const r = await api<{ changed: number; menus_generated: number }>(`/admin/markets/${m.country_code}/ordering?enabled=${enabled}`, { method: 'POST' })
      toast.ok(`${m.name}: ${r.changed} restaurants ${enabled ? 'enabled' : 'switched to listing only'}`)
    } catch (e) { toast.err((e as Error).message) }
  }
  const edit = (code: number, patch: Partial<AdminMarket>) => setRows((cur) => cur.map((m) => (m.country_code === code ? { ...m, ...patch } : m)))
  const num = (v: string) => (v === '' ? 0 : +v)
  return (
    <>
      <p className="muted small">Fees and tax are starting estimates — set the real values for each country before launch. Amounts are in the major unit of the country’s currency.</p>
      <div className="stack">
        {rows.map((m) => (
          <div key={m.country_code} className="card">
            <div className="row between wrap"><h3 style={{ margin: 0 }}>{flag(m.country_code)} {m.name} <span className="muted small">{m.currency}</span></h3>
              <span className="row"><button className="btn sm" onClick={() => ordering(m, true)}>Enable ordering</button><button className="btn sm ghost" onClick={() => ordering(m, false)}>Listing only</button></span></div>
            <div className="grid2" style={{ marginTop: 10 }}>
              <label className="field">Tax %<input className="input" type="number" min={0} max={60} step="0.1" value={m.tax_percent} onChange={(e) => edit(m.country_code, { tax_percent: num(e.target.value) })} /></label>
              <label className="field">Base delivery fee ({m.currency})<input className="input" type="number" min={0} step="0.01" value={m.base_fee_minor / 100} onChange={(e) => edit(m.country_code, { base_fee_minor: Math.round(num(e.target.value) * 100) })} /></label>
              <label className="field">Per km after free distance ({m.currency})<input className="input" type="number" min={0} step="0.01" value={m.per_km_minor / 100} onChange={(e) => edit(m.country_code, { per_km_minor: Math.round(num(e.target.value) * 100) })} /></label>
              <label className="field">Free distance (km)<input className="input" type="number" min={0} step="0.5" value={m.free_km} onChange={(e) => edit(m.country_code, { free_km: num(e.target.value) })} /></label>
              <label className="field">Max delivery distance (km)<input className="input" type="number" min={1} step="0.5" value={m.max_km} onChange={(e) => edit(m.country_code, { max_km: num(e.target.value) })} /></label>
            </div>
            <button className="btn sm violet" onClick={() => save(m)}>Save {m.name}</button>
          </div>
        ))}
      </div>
    </>
  )
}

function Orders() {
  const [rows, setRows] = useState<Order[]>([])
  const [status, setStatus] = useState('')
  useEffect(() => { api<Order[]>(`/admin/orders?status=${status}`).then(setRows).catch(() => {}) }, [status])
  return (
    <>
      <select className="input" style={{ width: 'auto', marginBottom: 12 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
        <option value="">All statuses</option>
        {['PENDING_PAYMENT', 'PLACED', 'ACCEPTED', 'PREPARING', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED', 'REJECTED'].map((s) => <option key={s}>{s}</option>)}
      </select>
      <div className="card scroll-x">
        <table className="t">
          <thead><tr><th>#</th><th>Restaurant</th><th>Customer</th><th>Rider</th><th>Total</th><th>Payment</th><th>Status</th></tr></thead>
          <tbody>{rows.map((o) => (
            <tr key={o.id}><td>{o.id}</td><td>{o.restaurant.name}</td><td>{o.customer.name}</td><td>{o.rider?.name ?? '—'}</td><td>{money(o.total_minor, o.currency)}</td><td>{o.payment_method} · {o.payment_status.toLowerCase()}</td><td><StatusBadge status={o.status} /></td></tr>
          ))}</tbody>
        </table>
        {rows.length === 0 && <p className="muted">No orders.</p>}
      </div>
    </>
  )
}

function Users() {
  const toast = useToast()
  const [rows, setRows] = useState<User[]>([])
  const [role, setRole] = useState('')
  const load = useCallback(() => api<User[]>(`/admin/users?role=${role}`).then(setRows).catch((e) => toast.err(e.message)), [role, toast])
  useEffect(() => { void load() }, [load])
  return (
    <>
      <select className="input" style={{ width: 'auto', marginBottom: 12 }} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filter by role">
        <option value="">All roles</option><option>customer</option><option>owner</option><option>rider</option><option>admin</option>
      </select>
      <div className="card scroll-x">
        <table className="t">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Active</th></tr></thead>
          <tbody>{rows.map((u) => (
            <tr key={u.id}><td>{u.name}</td><td className="muted">{u.email}</td><td><span className="badge">{u.role}</span></td>
              <td>{u.role === 'admin' ? '—' : <input type="checkbox" checked={u.is_active} aria-label={`${u.name} active`} onChange={async (e) => { await api(`/admin/users/${u.id}/active?active=${e.target.checked}`, { method: 'POST' }).catch((x) => toast.err(x.message)); void load() }} />}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  )
}

function Coupons() {
  const toast = useToast()
  const [rows, setRows] = useState<CouponRow[]>([])
  const [markets, setMarkets] = useState<AdminMarket[]>([])
  const [f, setF] = useState({ code: '', percent: 10, cap: 100, min: 0, country: '' })
  const load = useCallback(() => api<CouponRow[]>('/admin/coupons').then(setRows).catch((e) => toast.err(e.message)), [toast])
  useEffect(() => { void load(); api<AdminMarket[]>('/admin/markets').then(setMarkets).catch(() => {}) }, [load])
  const cur = markets.find((m) => String(m.country_code) === f.country)?.currency
  const curOf = (code: number | null) => markets.find((m) => m.country_code === code)?.currency
  async function add() {
    try {
      await api('/admin/coupons', { body: { code: f.code, percent: f.percent, max_discount_minor: Math.round(f.cap * 100), min_order_minor: Math.round(f.min * 100), country_code: f.country ? +f.country : null } })
      setF({ ...f, code: '' }); void load()
    } catch (e) { toast.err((e as Error).message) }
  }
  const amount = (minor: number, code: number | null) => { const c = curOf(code); return minor === 0 ? '—' : c ? money(minor, c) : `${(minor / 100).toFixed(2)}` }
  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3>New coupon</h3>
        <div className="grid2">
          <label className="field">Code<input className="input" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></label>
          <label className="field">Valid in<select className="input" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}><option value="">Every country</option>{markets.map((m) => <option key={m.country_code} value={m.country_code}>{flag(m.country_code)} {m.name}</option>)}</select></label>
          <label className="field">Discount %<input className="input" type="number" min={1} max={90} value={f.percent} onChange={(e) => setF({ ...f, percent: +e.target.value })} /></label>
          <label className="field">Max discount ({cur ?? 'currency'}) — 0 = no cap<input className="input" type="number" min={0} value={f.cap} onChange={(e) => setF({ ...f, cap: +e.target.value })} /></label>
          <label className="field">Min order ({cur ?? 'currency'})<input className="input" type="number" min={0} value={f.min} onChange={(e) => setF({ ...f, min: +e.target.value })} /></label>
        </div>
        {!f.country && <p className="muted small">Amounts for an all-country coupon are read in each customer’s own currency — use 0 for the cap and minimum, or pick a country.</p>}
        <button className="btn sm violet" onClick={add}>Create coupon</button>
      </div>
      <div className="card scroll-x">
        <table className="t">
          <thead><tr><th>Code</th><th>Where</th><th>Off</th><th>Cap</th><th>Min order</th><th>Active</th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id}><td><b>{c.code}</b></td><td>{c.country_code === null ? ' All' : `${flag(c.country_code)} ${markets.find((m) => m.country_code === c.country_code)?.name ?? c.country_code}`}</td><td>{c.percent}%</td><td>{c.max_discount_minor === 0 ? 'No cap' : amount(c.max_discount_minor, c.country_code)}</td><td>{amount(c.min_order_minor, c.country_code)}</td>
              <td><input type="checkbox" checked={c.active} aria-label={`${c.code} active`} onChange={async () => { await api(`/admin/coupons/${c.id}/toggle`, { method: 'POST' }); void load() }} /></td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  )
}

function Import() {
  const toast = useToast()
  const [result, setResult] = useState<{ kind: string; created: number; updated: number; errors: string[]; note?: string } | null>(null)
  async function zomato(file?: File) {
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    try {
      const r = await api<Record<string, number>>('/admin/import/zomato', { form })
      setResult({ kind: 'Zomato dataset', created: r.created, updated: r.updated, errors: [], note: `${r.orderable} orderable, ${r.listing_only} listing-only, ${r.skipped_no_coordinates} skipped (no coordinates), ${r.skipped_unknown_country + r.skipped_other} skipped (other)` })
      toast.ok(`Imported: ${r.created} new, ${r.updated} updated`)
    } catch (e) { toast.err((e as Error).message) }
  }
  async function upload(kind: 'restaurants' | 'menu', file?: File) {
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    try {
      const r = await api<{ created: number; updated: number; errors: string[] }>(`/admin/import/${kind}`, { form })
      setResult({ kind, ...r })
      toast.ok(`Imported: ${r.created} new, ${r.updated} updated`)
    } catch (e) { toast.err((e as Error).message) }
  }
  return (
    <div className="grid2" style={{ alignItems: 'start' }}>
      <div className="card" style={{ gridColumn: '1 / -1' }}>
        <h3>Zomato restaurants dataset</h3>
        <p className="muted small">Upload the Zomato CSV to (re)load listings worldwide. Safe to repeat — rows are matched on <code>Restaurant ID</code>, so restaurants you edited or claimed aren’t duplicated.</p>
        <input type="file" accept=".csv" onChange={(e) => zomato(e.target.files?.[0])} aria-label="Upload Zomato CSV" />
      </div>
      <div className="card">
        <h3>1 · Restaurants CSV</h3>
        <p className="muted small">Columns: <code>name, country_code, city, area, address, lat, lng, cuisines, veg_only, phone, fssai, prep_minutes, description, emoji</code>. Existing restaurants (same name + area) are updated.</p>
        <input type="file" accept=".csv" onChange={(e) => upload('restaurants', e.target.files?.[0])} aria-label="Upload restaurants CSV" />
      </div>
      <div className="card">
        <h3>2 · Menu CSV</h3>
        <p className="muted small">Columns: <code>restaurant_name, category, item_name, description, price, veg</code> (price in the restaurant’s own currency, veg = yes/no); optional <code>city</code> disambiguates same-named restaurants. Import restaurants first.</p>
        <input type="file" accept=".csv" onChange={(e) => upload('menu', e.target.files?.[0])} aria-label="Upload menu CSV" />
      </div>
      {result && (
        <div className="card" style={{ gridColumn: '1 / -1' }}>
          <b>Last import ({result.kind}):</b> {result.created} created, {result.updated} updated, {result.errors.length} problem rows.{result.note && <> {result.note}.</>}
          {result.errors.map((e, i) => <div key={i} className="small" style={{ color: 'var(--danger)' }}>{e}</div>)}
        </div>
      )}
    </div>
  )
}
