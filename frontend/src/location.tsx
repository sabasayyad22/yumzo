import { useEffect, useState } from 'react'
import { api } from './api'
import { Modal } from './components'
import { useGeo } from './state'
import type { Locality, Place } from './types'
import { flag } from './util'

/** Country → city → neighbourhood. Neighbourhood centres come from the restaurant data, so no map key is needed. */
export function LocationPicker({
  value,
  onChange,
  showArea = true,
}: {
  value: { country_code: number; city: string; area?: string } | null
  onChange: (p: Place) => void
  showArea?: boolean
}) {
  const { markets } = useGeo()
  const [areas, setAreas] = useState<Locality[]>([])
  const cc = value?.country_code
  const city = value?.city
  const market = markets.find((m) => m.country_code === cc)

  useEffect(() => {
    if (cc === undefined || !city) return
    let live = true
    api<Locality[]>(`/localities?country=${cc}&city=${encodeURIComponent(city)}`).then((l) => {
      if (!live) return
      setAreas(l)
      const cur = l.find((a) => a.name === value?.area)
      if (!cur && l[0]) onChange({ country_code: cc, city, area: l[0].name, lat: l[0].lat, lng: l[0].lng })
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cc, city])

  function pickCountry(code: number) {
    const m = markets.find((x) => x.country_code === code)
    if (m?.cities[0]) onChange({ country_code: code, city: m.cities[0].city, area: '', lat: 0, lng: 0 })
  }

  if (!markets.length) return <p className="muted small">Loading places…</p>
  return (
    <div className="grid2">
      <label className="field">Country
        <select className="input" value={cc ?? ''} onChange={(e) => pickCountry(+e.target.value)}>
          {markets.map((m) => <option key={m.country_code} value={m.country_code}>{flag(m.country_code)} {m.name}</option>)}
        </select>
      </label>
      <label className="field">City
        <select className="input" value={city ?? ''} onChange={(e) => cc !== undefined && onChange({ country_code: cc, city: e.target.value, area: '', lat: 0, lng: 0 })}>
          {market?.cities.map((c) => <option key={c.city}>{c.city}</option>)}
        </select>
      </label>
      {showArea && (
        <label className="field" style={{ gridColumn: '1 / -1' }}>Neighbourhood
          <select
            className="input"
            value={value?.area ?? ''}
            onChange={(e) => {
              const a = areas.find((x) => x.name === e.target.value)
              if (a && cc !== undefined && city) onChange({ country_code: cc, city, area: a.name, lat: a.lat, lng: a.lng })
            }}
          >
            {areas.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
          </select>
        </label>
      )}
    </div>
  )
}

/** Header " City" switcher. */
export function CityModal() {
  const { loc, setLoc, closePicker, markets } = useGeo()
  const [draft, setDraft] = useState(loc)
  const market = markets.find((m) => m.country_code === draft?.country_code)
  return (
    <Modal onClose={closePicker}>
      <h2>Where are you? </h2>
      <p className="muted small">Pick a city to see its restaurants. {markets.length} countries available.</p>
      <LocationPicker value={draft} showArea={false} onChange={(p) => setDraft({ country_code: p.country_code, city: p.city })} />
      {market && draft && (
        <p className="muted small">
          {market.cities.find((c) => c.city === draft.city)?.restaurants ?? 0} restaurants ·{' '}
          {market.cities.find((c) => c.city === draft.city)?.orderable ?? 0} can take Yumzo orders
        </p>
      )}
      <button
        className="btn block"
        disabled={!draft}
        onClick={() => {
          if (draft) setLoc(draft)
          closePicker()
        }}
      >
        Show restaurants
      </button>
    </Modal>
  )
}
