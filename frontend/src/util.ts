/** Format an amount held in minor units (cents, paise, …) in the given ISO currency. */
export function money(minor: number, currency: string): string {
  const major = minor / 100
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: minor % 100 ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(major)
  } catch {
    return `${currency} ${major.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
  }
}

const ISO2: Record<number, string> = {
  1: 'IN', 14: 'AU', 30: 'BR', 37: 'CA', 94: 'ID', 148: 'NZ', 162: 'PH', 166: 'QA',
  184: 'SG', 189: 'ZA', 191: 'LK', 208: 'TR', 214: 'AE', 215: 'GB', 216: 'US',
}
export function flag(countryCode: number): string {
  const iso = ISO2[countryCode]
  return iso ? String.fromCodePoint(...[...iso].map((c) => 127397 + c.charCodeAt(0))) : ''
}

export const STATUS_LABEL: Record<string, string> = {
  PENDING_PAYMENT: 'Awaiting payment',
  PLACED: 'Order placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready for pickup',
  PICKED_UP: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REJECTED: 'Declined by restaurant',
}

export const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY', 'PICKED_UP', 'DELIVERED']

export const STATUS_TONE = (s: string): 'good' | 'bad' | 'warn' | 'info' =>
  s === 'DELIVERED' ? 'good' : s === 'CANCELLED' || s === 'REJECTED' ? 'bad' : s === 'PENDING_PAYMENT' ? 'warn' : 'info'

export function timeAgo(iso: string | null): string {
  if (!iso) return ''
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.round(mins / 60)
  if (h < 24) return `${h} h ago`
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

export function mapsLink(lat: number, lng: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}
