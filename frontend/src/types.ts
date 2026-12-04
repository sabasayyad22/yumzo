export type Role = 'customer' | 'owner' | 'rider' | 'admin'

export interface User {
  id: number
  name: string
  email: string
  phone: string
  role: Role
  is_active: boolean
}

export interface Restaurant {
  id: number
  name: string
  description: string
  area: string
  address: string
  lat: number
  lng: number
  cuisines: string[]
  veg_only: boolean
  emoji: string
  rating: number
  rating_count: number
  prep_minutes: number
  min_order_minor: number
  is_open: boolean
  is_approved: boolean
  fssai: string
  phone: string
  country_code: number
  country: string
  city: string
  currency: string
  accepts_orders: boolean
  menu_is_sample: boolean
  avg_cost_minor: number
  price_range: number
  source: string
}

export interface MenuItem {
  id: number
  restaurant_id: number
  category: string
  name: string
  description: string
  price_minor: number
  is_veg: boolean
  available: boolean
}

export interface RestaurantDetail extends Restaurant {
  menu: MenuItem[]
}

export interface Address {
  id: number
  label: string
  line: string
  area: string
  lat: number
  lng: number
}

export interface OrderEvent {
  status: string
  note: string
  at: string | null
}

export interface OrderItemOut {
  menu_item_id: number
  name: string
  quantity: number
  price_minor: number
  note: string
  is_veg: boolean
}

export interface Order {
  id: number
  currency: string
  status: string
  payment_method: 'COD' | 'ONLINE'
  payment_status: string
  subtotal_minor: number
  discount_minor: number
  delivery_fee_minor: number
  tax_minor: number
  total_minor: number
  coupon_code: string
  address_line: string
  address_lat: number
  address_lng: number
  distance_km: number
  notes: string
  eta_minutes: number
  created_at: string | null
  updated_at: string | null
  restaurant: { id: number; name: string; area: string; address: string; emoji: string; lat: number; lng: number; phone: string }
  customer: { name: string; phone: string }
  rider: { name: string; phone: string } | null
  items: OrderItemOut[]
  events: OrderEvent[]
  delivery_otp?: string
  reviewed?: boolean
  pickup_distance_km?: number
}

export interface Quote {
  subtotal_minor: number
  discount_minor: number
  delivery_fee_minor: number
  tax_minor: number
  total_minor: number
  distance_km: number
  eta_minutes: number
  coupon_code: string
  currency: string
}

export interface Coupon {
  code: string
  percent: number
  max_discount_minor: number
  min_order_minor: number
  country_code: number | null
  currency: string
}

export interface CityInfo {
  city: string
  restaurants: number
  orderable: number
}

export interface Market {
  country_code: number
  name: string
  currency: string
  restaurants: number
  orderable: number
  cities: CityInfo[]
}

export interface Locality {
  name: string
  lat: number
  lng: number
  count: number
}

export interface Paged<T> {
  total: number
  offset: number
  items: T[]
}

export interface Place {
  country_code: number
  city: string
  area: string
  lat: number
  lng: number
}
