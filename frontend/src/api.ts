import type { User } from './types'

const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')
const BASE = API_URL ? `${API_URL}/api` : '/api'
const KEY = 'yumzo_session'

export interface Session {
  access: string
  refresh: string
  user: User
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}

export function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s))
    else localStorage.removeItem(KEY)
  } catch {
    /* storage unavailable – session just lasts for this tab */
  }
  memory = s
}

let memory: Session | null = loadSession()
export const getSession = () => memory

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function messageFrom(data: unknown, fallback: string): string {
  const d = (data as { detail?: unknown })?.detail
  if (typeof d === 'string') return d
  if (Array.isArray(d) && d.length) {
    const first = d[0] as { loc?: string[]; msg?: string }
    const field = first.loc?.[first.loc.length - 1]
    return field ? `${field}: ${first.msg}` : first.msg || fallback
  }
  return fallback
}

let refreshing: Promise<boolean> | null = null

async function tryRefresh(): Promise<boolean> {
  const s = memory
  if (!s) return false

  refreshing ??= (async () => {
    try {
      const r = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: s.refresh }),
      })

      if (!r.ok) return false

      const d = await r.json()
      saveSession({
        access: d.access_token,
        refresh: d.refresh_token,
        user: d.user,
      })
      return true
    } catch {
      return false
    } finally {
      setTimeout(() => (refreshing = null), 0)
    }
  })()

  return refreshing
}

interface Opts {
  method?: string
  body?: unknown
  form?: FormData
}

export async function api<T = unknown>(
  path: string,
  opts: Opts = {},
  retry = true,
): Promise<T> {
  const headers: Record<string, string> = {}

  if (memory) headers.Authorization = `Bearer ${memory.access}`

  let body: BodyInit | undefined

  if (opts.form) body = opts.form
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opts.body)
  }

  let res: Response

  try {
    res = await fetch(BASE + path, {
      method: opts.method || (body ? 'POST' : 'GET'),
      headers,
      body,
    })
  } catch {
    throw new ApiError(
      'Can’t reach the server. Check your connection and try again.',
      0,
    )
  }

  if (res.status === 401 && retry && memory && !path.startsWith('/auth/')) {
    if (await tryRefresh()) return api<T>(path, opts, false)
    saveSession(null)
    window.dispatchEvent(new Event('yumzo-logout'))
  }

  const data = await res.json().catch(() => null)

  if (!res.ok) {
    throw new ApiError(
      messageFrom(data, `Something went wrong (${res.status})`),
      res.status,
    )
  }

  return data as T
}

export function wsUrl(path: string): string {
  if (API_URL) {
    const url = new URL(API_URL)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${url.origin}/api${path}`
  }

  const proto = location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${location.host}${BASE}${path}`
}
