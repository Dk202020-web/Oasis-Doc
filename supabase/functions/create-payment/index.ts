import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...cors, 'Content-Type': 'application/json' }
})
const SASPAY_MIN_AMOUNT_XAF = 200

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    if (Deno.env.get('SASPAY_ENABLED') !== 'true') return json({ error: 'Online payment is unavailable' }, 503)
    const authorization = req.headers.get('Authorization')
    if (!authorization) return json({ error: 'Sign in required' }, 401)
    const url = Deno.env.get('SUPABASE_URL')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const token = authorization.replace(/^Bearer\s+/i, '')
    const authClient = createClient(url, anonKey)
    const { data: authData, error: authError } = await authClient.auth.getUser(token)
    if (authError || !authData.user) return json({ error: 'Invalid session' }, 401)

    const input = await req.json().catch(() => null)
    const orderId = typeof input?.order_id === 'string' ? input.order_id : ''
    const network = input?.network
    const phone = typeof input?.phone === 'string' ? input.phone.trim() : ''
    if (!orderId || !['mtn_cm', 'orange_cm'].includes(network) || !/^\+237\d{9}$/.test(phone)) {
      return json({ error: 'Check the order, network and Cameroon phone number' }, 400)
    }

    const admin = createClient(url, serviceKey)
    const { data: order, error: orderError } = await admin.from('orders')
      .select('id,user_id,payment_status,paid_at,delivery_fee_xaf,delivery_needs_quote')
      .eq('id', orderId).maybeSingle()
    if (orderError || !order) return json({ error: 'Order not found' }, 404)
    if (order.user_id !== authData.user.id) return json({ error: 'Order not found' }, 404)
    if (order.payment_status !== 'pending' || order.paid_at) return json({ error: 'Order is already paid' }, 409)

    const { data: items, error: itemsError } = await admin.from('order_items')
      .select('price_at_order,payment_status,needs_quote')
      .eq('order_id', orderId)
    if (itemsError || !items?.length) return json({ error: 'Order has no payable items' }, 409)
    if (order.delivery_needs_quote || items.some((item) => item.needs_quote)) {
      return json({ error: 'Orders awaiting a quote cannot be paid online' }, 409)
    }
    if (items.some((item) => item.payment_status === 'paid')) return json({ error: 'Order is already paid' }, 409)
    const amount = items.reduce((sum, item) => sum + Number(item.price_at_order || 0), 0) + Number(order.delivery_fee_xaf || 0)
    if (!Number.isSafeInteger(amount) || amount <= 0) return json({ error: 'Order amount is invalid' }, 409)
    if (amount < SASPAY_MIN_AMOUNT_XAF) {
      return json({ error: `SasPay minimum payment amount is ${SASPAY_MIN_AMOUNT_XAF} XAF` }, 400)
    }

    const { data: profile } = await admin.from('users').select('full_name,email').eq('id', authData.user.id).maybeSingle()
    const email = profile?.email || authData.user.email || ''
    const names = String(profile?.full_name || authData.user.user_metadata?.full_name || '').trim().split(/\s+/).filter(Boolean)
    if (!email || names.length < 2) return json({ error: 'Add your email and full name to your account before paying' }, 400)
    const customer = { email, first_name: names[0], last_name: names.slice(1).join(' '), phone }

    let { data: attempt } = await admin.from('payment_attempts').select('*')
      .eq('order_id', orderId).eq('status', 'PENDING').maybeSingle()
    if (attempt && (attempt.network !== network || attempt.phone !== phone || Number(attempt.amount) !== amount)) {
      return json({ error: 'A payment is already pending for this order' }, 409)
    }
    if (attempt?.provider_transaction_id) return json({ attempt_id: attempt.id, checkout_url: '' })
    if (!attempt) {
      const { data: created, error: insertError } = await admin.from('payment_attempts').insert({
        order_id: orderId, amount, currency: 'XAF', network, phone, status: 'PENDING', provider: 'saspay'
      }).select('*').single()
      if (insertError) {
        const { data: pending } = await admin.from('payment_attempts').select('*')
          .eq('order_id', orderId).eq('status', 'PENDING').maybeSingle()
        if (!pending || pending.network !== network || pending.phone !== phone) return json({ error: 'A payment is already pending for this order' }, 409)
        attempt = pending
      } else attempt = created
    }

    const key = Deno.env.get('SASPAY_API_KEY') || ''
    const base = key.startsWith('sk_live_') ? 'https://api.saspay.me/api/v1'
      : key.startsWith('sk_test_') ? 'https://sandbox-api.saspay.me/api/v1' : ''
    if (!base) return json({ error: 'SasPay key is missing or has an unsupported prefix' }, 503)

    let response: Response
    try {
      response = await fetch(`${base}/payments/softpay/`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': attempt.id },
        body: JSON.stringify({
          amount: amount.toFixed(2), currency: 'XAF', country: 'CM', network,
          fee_charge_mode: 'ADD_ON', customer
        })
      })
    } catch {
      console.error('[create-payment] SasPay connection failed')
      return json({ error: 'Payment request could not be confirmed. Retry safely or use WhatsApp.' }, 502)
    }
    const body = await response.json().catch(() => ({}))
    const payment = body?.data ?? body
    if (!response.ok || typeof payment?.id !== 'string' || !payment.id) {
      const providerPayloads = [body, body?.data, body?.error]
        .filter((value) => value && typeof value === 'object' && !Array.isArray(value))
      const providerCode = providerPayloads
        .flatMap((payload) => [payload.code, payload.error_code, payload.error])
        .find((value) => typeof value === 'string' && value.length > 0)
      const validationDetails = providerPayloads.flatMap((payload) => {
        const errors = payload.errors ?? (typeof payload.error === 'object' ? payload.error : null)
        if (!errors || typeof errors !== 'object' || Array.isArray(errors)) return []
        return Object.entries(errors).map(([field, messages]) => {
          const detail = Array.isArray(messages) ? messages.map(String).join(', ') : String(messages)
          return `${field}: ${detail}`
        })
      })
      const providerMessage = [
        ...providerPayloads.flatMap((payload) => [payload.message, payload.detail]),
        ...validationDetails
      ]
        .find((value) => typeof value === 'string' && value.length > 0)
      const redact = (value: string) => [phone, customer.email, customer.first_name, customer.last_name]
        .filter((sensitive) => sensitive.length >= 3)
        .sort((a, b) => b.length - a.length)
        .reduce((result, sensitive) => result.replaceAll(sensitive, '[redacted]'), value)
        .replace(/[\r\n\t]+/g, ' ')
        .slice(0, 180)
      const diagnostic = [
        typeof providerCode === 'string' ? redact(providerCode) : '',
        typeof providerMessage === 'string' ? redact(providerMessage) : ''
      ].filter(Boolean).join(': ')
      const responseShape = providerPayloads.map((payload) => Object.keys(payload).join(',')).filter(Boolean).join(' / ')
      const failureReason = response.ok
        ? `SasPay response missing transaction id (${response.status})${diagnostic ? `: ${diagnostic}` : responseShape ? `; response fields: ${responseShape}` : ''}`
        : `SasPay request failed (${response.status})${diagnostic ? `: ${diagnostic}` : responseShape ? `; response fields: ${responseShape}` : ''}`
      console.error(`[create-payment] ${failureReason}`)
      if (response.status !== 409) {
        await admin.from('payment_attempts').update({ status: 'FAILED', failure_reason: failureReason, completed_at: new Date().toISOString() })
          .eq('id', attempt.id).eq('status', 'PENDING')
      }
      return json({ error: failureReason }, response.status === 409 ? 409 : 502)
    }

    const checkoutUrl = typeof payment.checkout_url === 'string' ? payment.checkout_url : ''
    const { error: saveError } = await admin.from('payment_attempts')
      .update({ provider_transaction_id: payment.id })
      .eq('id', attempt.id).eq('status', 'PENDING')
    if (saveError) {
      console.error('[create-payment] Could not save provider transaction id')
      return json({ error: 'Payment started but is being reconciled. Please wait or use WhatsApp.' }, 502)
    }
    console.log(`[create-payment] push started for attempt ${attempt.id}`)
    return json({ attempt_id: attempt.id, checkout_url: checkoutUrl })
  } catch {
    console.error('[create-payment] request failed')
    return json({ error: 'Payment could not be started' }, 500)
  }
})
