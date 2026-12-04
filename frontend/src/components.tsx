import { useEffect, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { CityModal } from './location'
import { useAuth, useCart, useGeo } from './state'
import type { Role } from './types'
import { STATUS_LABEL, STATUS_TONE, STEPS } from './util'

export function LogoMark() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="31" fill="#E85B45" />
      <path d="M10 13h12l10 13 10-13h12L36 34v17h-8V34z" fill="#FFF0D9" />
    </svg>
  )
}

export function Layout() {
  const { user, logout } = useAuth()
  const { count } = useCart()
  const { loc: place, pickerOpen, openPicker } = useGeo()
  const nav = useNavigate()
  const loc = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [loc.pathname])

  const home: Record<Role, { to: string; label: string }> = {
    customer: { to: '/orders', label: 'My orders' },
    owner: { to: '/owner', label: 'Restaurant' },
    rider: { to: '/rider', label: 'Deliveries' },
    admin: { to: '/admin', label: 'Admin' },
  }

  return (
    <>
      <header className="nav">
        <div className="container">
          <Link to="/" className="logo" aria-label="Yumzo home">
            <LogoMark /> yumzo
          </Link>
          <button className="citybtn" onClick={openPicker} aria-label={`Change city. Current: ${place?.city ?? 'none'}`}>
             {place?.city ?? 'Choose city'} ▾
          </button>
          <span className="grow" />
          {(!user || user.role === 'customer') && (
            <NavLink to="/" end className="link hide-sm">
              Restaurants
            </NavLink>
          )}
          {user && (
            <NavLink to={home[user.role].to} className="link">
              {home[user.role].label}
            </NavLink>
          )}
          {(!user || user.role === 'customer') && (
            <Link to="/checkout" className="btn sm cartbtn" aria-label={`Cart with ${count} items`}>
               Cart {count > 0 && <span className="count">{count}</span>}
            </Link>
          )}
          {user ? (
            <>
              <span className="hide-sm small">Hi, {user.name.split(' ')[0]}</span>
              <button
                className="btn sm ghost"
                style={{ color: '#fff', boxShadow: 'inset 0 0 0 2px rgba(255,255,255,.7)' }}
                onClick={() => {
                  logout()
                  nav('/')
                }}
              >
                Log out
              </button>
            </>
          ) : (
            <Link to="/login" className="btn sm violet" style={{ boxShadow: 'inset 0 0 0 2px #fff' }}>
              Log in
            </Link>
          )}
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      {pickerOpen && <CityModal />}
      <footer className="footer">
        <div className="container row between wrap">
          <div>
            <b>yumzo</b>
            <div className="tagline">Good food. Great mood.</div>
            <div className="small">Every craving deserves a celebration.</div>
          </div>
          <div className="small" style={{ maxWidth: 420 }}>
            Restaurant listings come from a public dataset and are not partners of Yumzo. Menus and prices shown as “sample” are illustrative estimates.
          </div>
        </div>
      </footer>
    </>
  )
}

export function Protected({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user } = useAuth()
  const loc = useLocation()
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />
  return <>{children}</>
}

export const VegDot = ({ veg }: { veg: boolean }) => (
  <span className={`vegdot ${veg ? '' : 'non'}`} title={veg ? 'Vegetarian' : 'Non-vegetarian'} role="img" aria-label={veg ? 'Vegetarian' : 'Non-vegetarian'} />
)

export const StatusBadge = ({ status }: { status: string }) => (
  <span className={`badge ${STATUS_TONE(status)}`}>{STATUS_LABEL[status] ?? status}</span>
)

export function Modal({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  )
}

export function Qty({ qty, onChange }: { qty: number; onChange: (n: number) => void }) {
  return (
    <span className="stepper">
      <button aria-label="Remove one" onClick={() => onChange(qty - 1)}>
        −
      </button>
      <span>{qty}</span>
      <button aria-label="Add one" onClick={() => onChange(Math.min(20, qty + 1))}>
        +
      </button>
    </span>
  )
}

const STEP_ICON: Record<string, string> = { PLACED: '', ACCEPTED: '', PREPARING: '', READY: '', PICKED_UP: '', DELIVERED: '' }
const STEP_TEXT: Record<string, string> = { PLACED: 'Placed', ACCEPTED: 'Accepted', PREPARING: 'Cooking', READY: 'Ready', PICKED_UP: 'On the way', DELIVERED: 'Delivered' }

export function Tracker({ status }: { status: string }) {
  const idx = STEPS.indexOf(status)
  const pct = idx <= 0 ? 0 : (idx / (STEPS.length - 1)) * 100
  return (
    <div className="tracker" aria-label={`Order status: ${STATUS_LABEL[status] ?? status}`}>
      <div className="fill" style={{ width: `calc((100% - var(--half) * 2) * ${pct / 100})` }} />
      {STEPS.map((s, i) => (
        <div key={s} className={`step ${i < idx || status === 'DELIVERED' ? 'done' : i === idx ? 'now' : ''}`}>
          <div className="dot">{i < idx || status === 'DELIVERED' ? '' : STEP_ICON[s]}</div>
          {STEP_TEXT[s]}
        </div>
      ))}
    </div>
  )
}

export const Empty = ({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) => (
  <div className="empty">
    <div className="big">{icon}</div>
    <h3>{title}</h3>
    {children}
  </div>
)

export const Loading = ({ rows = 6 }: { rows?: number }) => (
  <div className="rgrid">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="skeleton" />
    ))}
  </div>
)
