import { useCallback, useState, type ReactNode } from 'react'
import { api } from './api'
import { Modal } from './components'
import { useAuth, useToast } from './state'
import { money } from './util'

interface PayInit {
  mode: 'mock' | 'razorpay'
  provider_order_id: string
  amount_minor: number
  currency: string
  key_id: string
}

declare global {
  interface Window {
    Razorpay?: new (o: Record<string, unknown>) => { open: () => void; on: (e: string, cb: () => void) => void }
  }
}

function loadRazorpay(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true)
  return new Promise((resolve) => {
    const s = document.createElement('script')
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'
    s.onload = () => resolve(true)
    s.onerror = () => resolve(false)
    document.body.appendChild(s)
  })
}

/** Handles both Razorpay (live/test keys) and the built-in demo payment mode. */
export function usePay(onPaid: (orderId: number) => void): { pay: (orderId: number) => Promise<void>; modal: ReactNode } {
  const toast = useToast()
  const { user } = useAuth()
  const [mock, setMock] = useState<{ orderId: number; po: string; amount: number; currency: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const verify = useCallback(
    async (orderId: number, po: string, paymentId: string, signature: string) => {
      await api('/payments/verify', { body: { order_id: orderId, provider_order_id: po, provider_payment_id: paymentId, signature } })
      toast.ok('Payment confirmed')
      onPaid(orderId)
    },
    [onPaid, toast],
  )

  const pay = useCallback(
    async (orderId: number) => {
      try {
        const p = await api<PayInit>(`/payments/${orderId}/create`, { method: 'POST' })
        if (p.mode === 'mock') {
          setMock({ orderId, po: p.provider_order_id, amount: p.amount_minor, currency: p.currency })
          return
        }
        if (!(await loadRazorpay()) || !window.Razorpay) throw new Error('Could not load the payment window. Check your connection.')
        const rz = new window.Razorpay({
          key: p.key_id,
          amount: p.amount_minor,
          currency: p.currency,
          name: 'Yumzo',
          description: `Order #${orderId}`,
          order_id: p.provider_order_id,
          prefill: { name: user?.name, email: user?.email, contact: user?.phone },
          theme: { color: '#A92324' },
          handler: (resp: { razorpay_payment_id: string; razorpay_signature: string }) =>
            verify(orderId, p.provider_order_id, resp.razorpay_payment_id, resp.razorpay_signature).catch((e) => toast.err(e.message)),
          modal: { ondismiss: () => toast.err('Payment not completed. You can retry from your order page.') },
        })
        rz.open()
      } catch (e) {
        toast.err((e as Error).message)
      }
    },
    [toast, user, verify],
  )

  const modal = mock ? (
    <Modal onClose={() => !busy && setMock(null)}>
      <h2>Complete your payment</h2>
      <p className="muted">Demo mode — no real money moves. Add Razorpay keys on the server to take real payments.</p>
      <div className="card flat" style={{ textAlign: 'center', margin: '14px 0' }}>
        <div className="muted small">Amount to pay</div>
        <div style={{ fontFamily: 'var(--font-head)', fontSize: '2.2rem', color: 'var(--violet)' }}>{money(mock.amount, mock.currency)}</div>
      </div>
      <div className="stack">
        <button
          className="btn block"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await verify(mock.orderId, mock.po, '', 'mock_success')
              setMock(null)
            } catch (e) {
              toast.err((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Processing…' : 'Pay now'}
        </button>
        <button
          className="btn ghost block"
          disabled={busy}
          onClick={async () => {
            await api('/payments/verify', { body: { order_id: mock.orderId, provider_order_id: mock.po, signature: 'fail' } }).catch(() => {})
            toast.err('Payment failed (simulated). You can retry from your order page.')
            setMock(null)
            onPaid(mock.orderId) // refresh the order page so it shows the failed payment + "Pay now"
          }}
        >
          Simulate a failed payment
        </button>
      </div>
    </Modal>
  ) : null

  return { pay, modal }
}
