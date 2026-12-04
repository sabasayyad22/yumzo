import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { Empty, Qty, VegDot } from '../components'
import { useCart } from '../state'
import type { RestaurantDetail } from '../types'
import { mapsLink, money } from '../util'
import { foodPhotoFor } from '../foodPhotos'

export default function RestaurantPage() {
  const { id } = useParams()
  const nav = useNavigate()
  const cart = useCart()
  const [r, setR] = useState<RestaurantDetail | null>(null)
  const [error, setError] = useState('')
  const [vegOnly, setVegOnly] = useState(false)

  useEffect(() => {
    setR(null)
    api<RestaurantDetail>(`/restaurants/${id}`).then(setR).catch((e) => setError(e.message))
  }, [id])

  const dishPhoto = (name: string, category: string) => foodPhotoFor(`${name} ${category}`, 500)

  const groups = useMemo(() => {
    const m = new Map<string, RestaurantDetail['menu']>()
    r?.menu.filter((i) => !vegOnly || i.is_veg).forEach((i) => m.set(i.category, [...(m.get(i.category) ?? []), i]))
    return [...m.entries()]
  }, [r, vegOnly])

  if (error)
    return (
      <div className="container">
        <Empty icon="" title={error}>
          <Link to="/" className="btn">Back to restaurants</Link>
        </Empty>
      </div>
    )
  if (!r) return <div className="container" style={{ marginTop: 30 }}><div className="skeleton" /></div>

  const here = cart.restaurantId === r.id
  return (
    <div className="container" style={{ marginTop: 26 }}>
      <Link to="/" className="small">← All restaurants</Link>
      <div className="card row wrap" style={{ margin: '12px 0 24px', gap: 20 }}>
        <div className="restaurant-cover" role="img" aria-label={`${r.name} food`} style={{ backgroundImage: `url(${dishPhoto(r.cuisines.join(' '), 'restaurant')})` }} />
        <div className="grow">
          <h1 style={{ fontSize: '2rem', marginBottom: 4 }}>{r.name}</h1>
          <div className="muted">{r.cuisines.join(' · ')}</div>
          <div className="muted small">{r.address || r.area}</div>
          <div className="row wrap small" style={{ marginTop: 8 }}>
            {r.rating > 0 && <span className="rating"> {r.rating.toFixed(1)} ({r.rating_count})</span>}
            {r.accepts_orders ? <span>~{r.prep_minutes + 15} min</span> : <span className="badge warn">Not delivering yet</span>}
            {r.min_order_minor > 0 && <span>Min order {money(r.min_order_minor, r.currency)}</span>}
            {r.avg_cost_minor > 0 && <span className="cost">{money(r.avg_cost_minor, r.currency)} for two</span>}
            {r.veg_only && <span className="badge good">Pure veg</span>}
            {!r.is_open && <span className="badge bad">Closed right now</span>}
          </div>
        </div>
        {r.accepts_orders && !r.veg_only && (
          <button className={`chip ${vegOnly ? 'on' : ''}`} onClick={() => setVegOnly(!vegOnly)} aria-pressed={vegOnly}> Veg only</button>
        )}
      </div>

      {r.accepts_orders && r.menu_is_sample && (
        <div className="notice info" role="note">
          <b>Sample menu.</b> These dishes and prices are illustrative estimates based on this restaurant’s typical cost — not its real menu.
        </div>
      )}

      {!r.accepts_orders ? (
        <div className="card stack">
          <h3>Not taking Yumzo orders yet</h3>
          <p className="muted">
            This place is listed so you can discover it, but it hasn’t joined Yumzo delivery{r.country ? ` in ${r.country}` : ''}. Check back soon.
          </p>
          <div className="row wrap">
            <a className="btn ghost sm" href={mapsLink(r.lat, r.lng)} target="_blank" rel="noreferrer"> View on map</a>
            <Link className="btn sm" to="/">Browse other restaurants</Link>
          </div>
        </div>
      ) : (
      <div className="layout">
        <div className="card">
          {groups.map(([cat, items]) => (
            <section key={cat} style={{ marginBottom: 8 }}>
              <h3>{cat}</h3>
              {items.map((i) => {
                const qty = here ? cart.qtyOf(i.id) : 0
                return (
                  <div key={i.id} className="menuitem" style={{ opacity: i.available ? 1 : 0.5 }}>
                    <img className="dish-thumb" src={dishPhoto(i.name, i.category)} alt={i.name} loading="lazy" />
                    <div className="dish-copy">
                      <div className="row" style={{ gap: 8 }}><VegDot veg={i.is_veg} /><b>{i.name}</b></div>
                      <div className="muted small">{i.description}</div>
                      <div style={{ fontWeight: 700, marginTop: 4 }}>{money(i.price_minor, r.currency)}</div>
                    </div>
                    <div style={{ alignSelf: 'center' }}>
                      {!i.available ? (
                        <span className="badge warn">Sold out</span>
                      ) : qty > 0 ? (
                        <Qty qty={qty} onChange={(n) => cart.setQty(i.id, n)} />
                      ) : (
                        <button className="btn sm" disabled={!r.is_open} onClick={() => cart.add({ id: r.id, name: r.name, currency: r.currency }, i)}>Add +</button>
                      )}
                    </div>
                  </div>
                )
              })}
            </section>
          ))}
          {groups.length === 0 && <p className="muted">No dishes match.</p>}
        </div>

        <aside className="card sticky">
          <h3>Your cart</h3>
          {!here || cart.lines.length === 0 ? (
            <p className="muted">Nothing here yet. Add something delicious.</p>
          ) : (
            <>
              {cart.lines.map((l) => (
                <div key={l.item.id} className="row between" style={{ marginBottom: 10 }}>
                  <span className="grow small"><b>{l.item.name}</b><br />{money(l.item.price_minor * l.qty, r.currency)}</span>
                  <Qty qty={l.qty} onChange={(n) => cart.setQty(l.item.id, n)} />
                </div>
              ))}
              <div className="totals"><div className="grand"><span>Subtotal</span><span>{money(cart.subtotal, r.currency)}</span></div></div>
              <p className="muted small">Delivery fee, taxes and offers are added at checkout.</p>
              <button className="btn block" onClick={() => nav('/checkout')}>Go to checkout →</button>
            </>
          )}
        </aside>
      </div>
      )}
    </div>
  )
}
