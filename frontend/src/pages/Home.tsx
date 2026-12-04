import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { Empty, Loading } from '../components'
import { useGeo } from '../state'
import type { Coupon, Paged, Restaurant } from '../types'
import { money } from '../util'
import { foodPhotoFor } from '../foodPhotos'

const PAGE = 24

function restaurantPhoto(cuisines: string[]) {
  return foodPhotoFor(cuisines.join(' '), 1000)
}

export default function Home() {
  const { loc, markets, openPicker } = useGeo()
  const [items, setItems] = useState<Restaurant[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [facets, setFacets] = useState<{ areas: { name: string; count: number }[]; cuisines: string[]; has_veg: boolean }>({ areas: [], cuisines: [], has_veg: false })
  const [coupons, setCoupons] = useState<Coupon[]>([])
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  const [area, setArea] = useState('')
  const [cuisine, setCuisine] = useState('')
  const [veg, setVeg] = useState(false)
  const [orderable, setOrderable] = useState(false)
  const [sort, setSort] = useState('rating')
  const reqId = useRef(0)

  const market = markets.find((m) => m.country_code === loc?.country_code)
  const cityInfo = market?.cities.find((c) => c.city === loc?.city)

  // a new city starts with clean filters
  useEffect(() => {
    setArea('')
    setCuisine('')
    setVeg(false)
    setQ('')
    setDebounced('')
    if (!loc) return
    const p = `country=${loc.country_code}&city=${encodeURIComponent(loc.city)}`
    api<typeof facets>(`/filters?${p}`).then(setFacets).catch(() => {})
    api<Coupon[]>(`/coupons?country=${loc.country_code}`).then(setCoupons).catch(() => {})
  }, [loc?.country_code, loc?.city]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 300)
    return () => clearTimeout(t)
  }, [q])

  const load = useCallback(
    async (offset: number) => {
      if (!loc) return
      const id = ++reqId.current
      const p = new URLSearchParams({
        country: String(loc.country_code), city: loc.city, q: debounced, area, cuisine, sort,
        limit: String(PAGE), offset: String(offset),
      })
      if (veg) p.set('veg', 'true')
      if (orderable) p.set('orderable', 'true')
      setLoading(true)
      setError('')
      try {
        const page = await api<Paged<Restaurant>>(`/restaurants?${p}`)
        if (id !== reqId.current) return // a newer request superseded this one
        setItems((cur) => (offset === 0 ? page.items : [...cur, ...page.items]))
        setTotal(page.total)
      } catch (e) {
        if (id === reqId.current) setError((e as Error).message)
      } finally {
        if (id === reqId.current) setLoading(false)
      }
    },
    [loc, debounced, area, cuisine, veg, orderable, sort],
  )
  useEffect(() => {
    void load(0)
  }, [load])

  const clear = () => { setQ(''); setArea(''); setCuisine(''); setVeg(false); setOrderable(false) }

  return (
    <>
      <section className="hero hero-cinematic">
        <div className="hero-film" aria-hidden="true">
          <div className="hero-frame hero-frame-one" />
          <div className="hero-frame hero-frame-two" />
          <div className="hero-frame hero-frame-three" />
          <div className="hero-shade" />
        </div>
        <div className="container hero-content">
          <div className="tag small" style={{ fontWeight: 800, letterSpacing: '.16em' }}>
            {loc ? `${loc.city.toUpperCase()} · DELIVERED` : 'FRESHLY MADE · DELIVERED'}
          </div>
          <h1>Good food.<br />Great mood.</h1>
          <p className="lead">Your cravings have a new address. Discover great places in {loc?.city ?? 'your city'} — a little fun, a lot of flavour.</p>
          <form className="searchbar" role="search" onSubmit={(e) => { e.preventDefault(); document.getElementById('restaurant-discovery')?.scrollIntoView({ behavior: 'smooth' }) }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search restaurants, cuisines or dishes" aria-label="Search restaurants, cuisines or dishes" />
            <button className="btn" type="submit">Search</button>
          </form>
          <button className="btn sm hero-location" onClick={openPicker}>Not in {loc?.city ?? 'this city'}? Change location</button>
          <div className="hero-caption">A little fun, a lot of flavour.</div>
        </div>
        <div className="hero-scroll-hint" aria-hidden="true"><span /> Explore what’s cooking</div>
      </section>

      <div className="container discovery-shell" id="restaurant-discovery" style={{ marginTop: -30 }}>
        {coupons.length > 0 && (
          <div className="row" style={{ overflowX: 'auto', paddingBottom: 6 }}>
            {coupons.map((c) => (
              <div key={c.code} className="offer">
                 {c.percent}% OFF · use <b>{c.code}</b>
                {c.min_order_minor > 0 && c.currency && <span className="small"> (above {money(c.min_order_minor, c.currency)})</span>}
              </div>
            ))}
          </div>
        )}

        {cityInfo && cityInfo.orderable === 0 && (
          <div className="notice" style={{ marginTop: 22 }}>
             Ordering isn’t switched on in {loc?.city} yet — you can browse its {cityInfo.restaurants} restaurants, but not order.{' '}
            <button className="chip" onClick={openPicker}>Find a city where you can order</button>
          </div>
        )}

        <div className="row wrap" style={{ margin: '26px 0 18px' }}>
          <button className={`chip ${orderable ? 'on' : ''}`} onClick={() => setOrderable(!orderable)} aria-pressed={orderable}> Delivers on Yumzo</button>
          {facets.has_veg && <button className={`chip ${veg ? 'on' : ''}`} onClick={() => setVeg(!veg)} aria-pressed={veg}> Pure veg</button>}
          <select className="chip" value={area} onChange={(e) => setArea(e.target.value)} aria-label="Neighbourhood">
            <option value="">All neighbourhoods</option>
            {facets.areas.map((a) => <option key={a.name} value={a.name}>{a.name} ({a.count})</option>)}
          </select>
          <select className="chip" value={cuisine} onChange={(e) => setCuisine(e.target.value)} aria-label="Cuisine">
            <option value="">All cuisines</option>
            {facets.cuisines.map((a) => <option key={a}>{a}</option>)}
          </select>
          <span className="grow" />
          <select className="chip" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by">
            <option value="rating">Top rated</option>
            <option value="time">Fastest</option>
            <option value="cost">Lowest cost</option>
            <option value="name">A–Z</option>
          </select>
        </div>

        <div className="discovery-heading">
          <div><div className="eyebrow">MADE FOR YOUR MOOD</div><h2>{total === null ? 'Finding food…' : `${total.toLocaleString()} places to make you happy`}</h2><p className="muted">Explore restaurants and find your next favourite bite in {loc?.city ?? 'your city'}.</p></div>
        </div>
        {error && <div className="card" role="alert"> {error}</div>}
        {total === null && !error && <Loading />}
        {total === 0 && !loading && (
          <Empty icon="" title="Nothing matches that craving">
            <p>Try a different search or clear the filters.</p>
            <button className="btn" onClick={clear}>Clear filters</button>
          </Empty>
        )}

        <div className="rgrid">
          {items.map((r) => (
            <Link key={r.id} to={`/restaurant/${r.id}`} className={`rcard ${r.accepts_orders && r.is_open ? '' : 'closed'}`}>
              <div className="cover" aria-hidden="true" style={{ backgroundImage: `url(${restaurantPhoto(r.cuisines)})` }} />
              <div className="body">
                <div className="row between">
                  <h3 style={{ margin: 0 }}>{r.name}</h3>
                  {r.rating > 0 ? <span className="rating"> {r.rating.toFixed(1)}</span> : <span className="badge">New</span>}
                </div>
                <div className="muted small">{r.cuisines.join(' · ') || 'Restaurant'}</div>
                <div className="row small wrap" style={{ marginTop: 8 }}>
                  <span> {r.area}</span>
                  {r.accepts_orders ? <span>~{r.prep_minutes + 15} min</span> : <span className="badge warn">Not delivering yet</span>}
                  {r.avg_cost_minor > 0 && <span className="cost">{money(r.avg_cost_minor, r.currency)} for two</span>}
                  {r.veg_only && <span className="badge good">Pure veg</span>}
                  {!r.is_open && <span className="badge bad">Closed now</span>}
                </div>
              </div>
            </Link>
          ))}
        </div>
        {loading && items.length > 0 && <p className="muted" style={{ textAlign: 'center' }}>Loading…</p>}
        {total !== null && items.length < total && !loading && (
          <div style={{ textAlign: 'center', marginTop: 24 }}>
            <button className="btn violet" onClick={() => load(items.length)}>Show more ({(total - items.length).toLocaleString()} left)</button>
          </div>
        )}
      </div>
    </>
  )
}
