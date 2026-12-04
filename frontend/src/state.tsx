import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, getSession, saveSession } from './api'
import type { Market, MenuItem, User } from './types'

/* ------------------------------ Auth ------------------------------ */
interface AuthCtx {
  user: User | null
  login: (email: string, password: string) => Promise<User>
  register: (b: { name: string; email: string; phone: string; password: string; role: string }) => Promise<User>
  logout: () => void
}
const Auth = createContext<AuthCtx>(null!)
export const useAuth = () => useContext(Auth)

interface TokenResp {
  access_token: string
  refresh_token: string
  user: User
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(getSession()?.user ?? null)

  useEffect(() => {
    const out = () => setUser(null)
    window.addEventListener('yumzo-logout', out)
    return () => window.removeEventListener('yumzo-logout', out)
  }, [])

  const accept = (d: TokenResp) => {
    saveSession({ access: d.access_token, refresh: d.refresh_token, user: d.user })
    setUser(d.user)
    return d.user
  }
  const value = useMemo<AuthCtx>(
    () => ({
      user,
      login: async (email, password) => accept(await api<TokenResp>('/auth/login', { body: { email, password } })),
      register: async (b) => accept(await api<TokenResp>('/auth/register', { body: b })),
      logout: () => {
        saveSession(null)
        setUser(null)
      },
    }),
    [user],
  )
  return <Auth.Provider value={value}>{children}</Auth.Provider>
}

/* ------------------------------ Cart ------------------------------ */
export interface CartLine {
  item: MenuItem
  qty: number
}
interface CartState {
  restaurantId: number | null
  restaurantName: string
  currency: string
  lines: CartLine[]
}
type CartRestaurant = { id: number; name: string; currency: string }
interface CartCtx extends CartState {
  count: number
  subtotal: number
  qtyOf: (id: number) => number
  add: (restaurant: CartRestaurant, item: MenuItem) => void
  setQty: (id: number, qty: number) => void
  clear: () => void
  replaceWith: (restaurant: CartRestaurant, lines: CartLine[]) => void
}
const CART_KEY = 'yumzo_cart_v2'
const EMPTY: CartState = { restaurantId: null, restaurantName: '', currency: '', lines: [] }
const Cart = createContext<CartCtx>(null!)
export const useCart = () => useContext(Cart)

function loadCart(): CartState {
  try {
    const raw = localStorage.getItem(CART_KEY)
    return raw ? (JSON.parse(raw) as CartState) : EMPTY
  } catch {
    return EMPTY
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CartState>(loadCart)

  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(state))
    } catch {
      /* ignore */
    }
  }, [state])

  const add = useCallback((r: CartRestaurant, item: MenuItem) => {
    setState((s) => {
      if (s.restaurantId && s.restaurantId !== r.id && s.lines.length) {
        if (!window.confirm(`Your cart has items from ${s.restaurantName}. Start a new cart with ${r.name}?`)) return s
        return { restaurantId: r.id, restaurantName: r.name, currency: r.currency, lines: [{ item, qty: 1 }] }
      }
      const existing = s.lines.find((l) => l.item.id === item.id)
      const lines = existing
        ? s.lines.map((l) => (l.item.id === item.id ? { ...l, qty: Math.min(20, l.qty + 1) } : l))
        : [...s.lines, { item, qty: 1 }]
      return { restaurantId: r.id, restaurantName: r.name, currency: r.currency, lines }
    })
  }, [])

  const setQty = useCallback((id: number, qty: number) => {
    setState((s) => {
      const lines = s.lines.map((l) => (l.item.id === id ? { ...l, qty } : l)).filter((l) => l.qty > 0)
      return lines.length ? { ...s, lines } : EMPTY
    })
  }, [])

  const value = useMemo<CartCtx>(
    () => ({
      ...state,
      count: state.lines.reduce((n, l) => n + l.qty, 0),
      subtotal: state.lines.reduce((n, l) => n + l.qty * l.item.price_minor, 0),
      qtyOf: (id) => state.lines.find((l) => l.item.id === id)?.qty ?? 0,
      add,
      setQty,
      clear: () => setState(EMPTY),
      replaceWith: (r, lines) => setState({ restaurantId: r.id, restaurantName: r.name, currency: r.currency, lines }),
    }),
    [state, add, setQty],
  )
  return <Cart.Provider value={value}>{children}</Cart.Provider>
}

/* ------------------------------ Toasts ------------------------------ */
interface Toast {
  id: number
  text: string
  tone: 'ok' | 'err'
}
interface ToastCtx {
  ok: (t: string) => void
  err: (t: string) => void
}
const ToastC = createContext<ToastCtx>(null!)
export const useToast = () => useContext(ToastC)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const push = useCallback((text: string, tone: 'ok' | 'err') => {
    const id = Date.now() + Math.random()
    setItems((x) => [...x, { id, text, tone }])
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 4200)
  }, [])
  const value = useMemo(() => ({ ok: (t: string) => push(t, 'ok'), err: (t: string) => push(t, 'err') }), [push])
  return (
    <ToastC.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastC.Provider>
  )
}

/* ------------------------------ Location (country + city) ------------------------------ */
export interface Loc {
  country_code: number
  city: string
}
interface GeoCtx {
  markets: Market[]
  loc: Loc | null
  setLoc: (l: Loc) => void
  pickerOpen: boolean
  openPicker: () => void
  closePicker: () => void
}
const GeoC = createContext<GeoCtx>(null!)
export const useGeo = () => useContext(GeoC)

const LOC_KEY = 'yumzo_loc'
const DEFAULT_CITY = (import.meta.env.VITE_DEFAULT_CITY as string | undefined) ?? 'Pune'

function loadLoc(): Loc | null {
  try {
    const raw = localStorage.getItem(LOC_KEY)
    return raw ? (JSON.parse(raw) as Loc) : null
  } catch {
    return null
  }
}

export function GeoProvider({ children }: { children: ReactNode }) {
  const [markets, setMarkets] = useState<Market[]>([])
  const [loc, setLocState] = useState<Loc | null>(loadLoc)
  const [pickerOpen, setPickerOpen] = useState(false)

  const setLoc = useCallback((l: Loc) => {
    setLocState(l)
    try {
      localStorage.setItem(LOC_KEY, JSON.stringify(l))
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    api<Market[]>('/markets')
      .then((m) => {
        setMarkets(m)
        const valid = loc && m.some((c) => c.country_code === loc.country_code && c.cities.some((x) => x.city === loc.city))
        if (valid) return
        // First visit (or the saved city no longer exists): prefer the default city, else the busiest one.
        const home = m.flatMap((c) => c.cities.map((x) => ({ c, x }))).find(({ x }) => x.city === DEFAULT_CITY)
        const pick = home ?? (m[0] ? { c: m[0], x: m[0].cities[0] } : null)
        if (pick) setLoc({ country_code: pick.c.country_code, city: pick.x.city })
      })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const value = useMemo<GeoCtx>(
    () => ({ markets, loc, setLoc, pickerOpen, openPicker: () => setPickerOpen(true), closePicker: () => setPickerOpen(false) }),
    [markets, loc, setLoc, pickerOpen],
  )
  return <GeoC.Provider value={value}>{children}</GeoC.Provider>
}
