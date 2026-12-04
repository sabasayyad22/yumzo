import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../state'
import type { Role } from '../types'

const HOME: Record<Role, string> = { customer: '/', owner: '/owner', rider: '/rider', admin: '/admin' }

function useAfterLogin() {
  const nav = useNavigate()
  const loc = useLocation()
  const from = (loc.state as { from?: string } | null)?.from
  return (role: Role) => nav(from && role === 'customer' ? from : HOME[role], { replace: true })
}

export function Login() {
  const { login } = useAuth()
  const after = useAfterLogin()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      after((await login(email, password)).role)
    } catch (x) {
      setErr((x as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const demo = (e: string, p: string) => { setEmail(e); setPassword(p) }

  return (
    <div className="container" style={{ maxWidth: 460, marginTop: 40 }}>
      <form className="card" onSubmit={submit}>
        <h2>Welcome back </h2>
        <p className="muted">Log in to order, track and enjoy.</p>
        <label className="field">Email<input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field">Password<input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {err && <p role="alert" style={{ color: 'var(--danger)', fontWeight: 600 }}>{err}</p>}
        <button className="btn block" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        <p className="small">New to Yumzo? <Link to="/register">Create an account</Link></p>
        <hr style={{ border: 0, borderTop: '1px dashed var(--line)' }} />
        <p className="small muted" style={{ marginBottom: 6 }}>Demo accounts (sample data):</p>
        <div className="row wrap">
          <button type="button" className="chip" onClick={() => demo('customer@yumzo.dev', 'Demo@1234')}>Customer</button>
          <button type="button" className="chip" onClick={() => demo('owner@yumzo.dev', 'Demo@1234')}>Restaurant</button>
          <button type="button" className="chip" onClick={() => demo('rider@yumzo.dev', 'Demo@1234')}>Rider</button>
          <button type="button" className="chip" onClick={() => demo('admin@yumzo.dev', 'Admin@1234')}>Admin</button>
        </div>
      </form>
    </div>
  )
}

export function Register() {
  const { register } = useAuth()
  const after = useAfterLogin()
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', role: 'customer' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: string, v: string) => setF((s) => ({ ...s, [k]: v }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      after((await register(f)).role)
    } catch (x) {
      setErr((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="container" style={{ maxWidth: 480, marginTop: 40 }}>
      <form className="card" onSubmit={submit}>
        <h2>Join Yumzo </h2>
        <div className="row wrap" style={{ marginBottom: 14 }} role="radiogroup" aria-label="I want to">
          {[['customer', ' Order food'], ['owner', ' List my restaurant'], ['rider', ' Deliver']].map(([v, l]) => (
            <button type="button" key={v} role="radio" aria-checked={f.role === v} className={`chip ${f.role === v ? 'on' : ''}`} onClick={() => set('role', v)}>{l}</button>
          ))}
        </div>
        <label className="field">Full name<input className="input" required minLength={2} value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
        <div className="grid2">
          <label className="field">Email<input className="input" type="email" required value={f.email} onChange={(e) => set('email', e.target.value)} /></label>
          <label className="field">Phone<input className="input" type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></label>
        </div>
        <label className="field">Password (8+ characters)<input className="input" type="password" autoComplete="new-password" required minLength={8} value={f.password} onChange={(e) => set('password', e.target.value)} /></label>
        {err && <p role="alert" style={{ color: 'var(--danger)', fontWeight: 600 }}>{err}</p>}
        <button className="btn block" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
        <p className="small">Already have an account? <Link to="/login">Log in</Link></p>
      </form>
    </div>
  )
}
