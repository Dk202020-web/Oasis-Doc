import { createClient } from 'jsr:@supabase/supabase-js@2'

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void }

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' }
})

function apiBase(key: string) {
  if (key.startsWith('sk_live_')) return 'https://api.saspay.me/api/v1'
  if (key.startsWith('sk_test_')) return 'https://sandbox-api.saspay.me/api/v1'
  return ''
}

function sameHexConstantTime(expected: string, received: string) {
  let difference = expected.length ^ received.length
  for (let i = 0; i < expected.length; i++) {
    difference |= expected.charCodeAt(i) ^ (received.charCodeAt(i) || 0)
  }
  return difference === 0
}

async function validSignature(secret: string, timestamp: string, rawBody: string, received: string) {
  if (!/^\d+$/.test(timestamp)) return false
  const seconds = Number(timestamp)
  if (!Number.isSafeInteger(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${rawBody}`))
  const expected = Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return sameHexConstantTime(expected, received)
}

async function verifyAndSettle(eventName: string, data: Record<string, unknown>) {
  const keys = Object.keys(data)
  const pid = data.id ?? data.payment_id ?? data.transaction_id
  if (typeof pid !== 'string' || !pid) {
    console.log(`[saspay-webhook] ${eventName}: unknown payment keys=${keys.join(',').slice(0, 180)}`)
    return
  }
  const url = Deno.env.get('SUPABASE_URL')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: attempt, error } = await admin.from('payment_attempts')
    .select('id,provider_transaction_id')
    .eq('provider', 'saspay').eq('provider_transaction_id', pid).maybeSingle()
  if (error || !attempt) {
    console.log(`[saspay-webhook] ${eventName}: unknown payment keys=${keys.join(',').slice(0, 180)}`)
    return
  }

  const apiKey = Deno.env.get('SASPAY_API_KEY') || ''
  const base = apiBase(apiKey)
  if (!base) {
    console.error('[saspay-webhook] SasPay key missing or invalid')
    return
  }
  const response = await fetch(`${base}/payments/${encodeURIComponent(attempt.provider_transaction_id)}/verify/`, {
    headers: { Authorization: `Bearer ${apiKey}` }
  })
  if (!response.ok) {
    console.error(`[saspay-webhook] verify failed (${response.status})`)
    return
  }
  const body = await response.json().catch(() => ({}))
  const verified = body?.data ?? body
  if (!['SUCCESS', 'FAILED', 'CANCELLED'].includes(verified?.status)) {
    console.log(`[saspay-webhook] ${eventName}: verified ${String(verified?.status || 'unknown')}`)
    return
  }
  const { error: settleError } = await admin.rpc('settle_saspay_payment', {
    p_attempt_id: attempt.id,
    p_provider_transaction_id: attempt.provider_transaction_id,
    p_provider_status: verified.status,
    p_currency: verified.currency ?? null,
    p_charged_amount: verified.debited_amount ?? null,
    p_fee_amount: verified.client_fee ?? null,
    p_net_amount: verified.net_amount ?? null,
    p_failure_reason: verified.status === 'FAILED' || verified.status === 'CANCELLED' ? `SasPay verified ${verified.status}` : null
  })
  if (settleError) throw settleError
  console.log(`[saspay-webhook] ${eventName}: verified ${verified.status}`)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', {
    headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type,x-webhook-signature,x-webhook-timestamp,x-webhook-event', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
  })
  // Dashboard URL checks use GET/HEAD; these requests never process a payment.
  if (req.method === 'GET') return json({ ok: true })
  if (req.method === 'HEAD') return new Response(null, { status: 200 })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const rawBody = await req.text()
  const signature = req.headers.get('X-Webhook-Signature') || ''
  const timestamp = req.headers.get('X-Webhook-Timestamp') || ''
  const eventHeader = req.headers.get('X-Webhook-Event') || ''
  const secret = Deno.env.get('SASPAY_WEBHOOK_SECRET') || ''
  if (!secret || !signature || !timestamp) return json({ error: 'Invalid signature' }, 401)
  let signatureOk = false
  try { signatureOk = await validSignature(secret, timestamp, rawBody, signature) } catch { signatureOk = false }
  if (!signatureOk) return json({ error: 'Invalid signature' }, 401)

  const eventName = eventHeader.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 80) || 'unknown'
  let payload: Record<string, unknown> = {}
  try { payload = JSON.parse(rawBody) } catch {
    console.log(`[saspay-webhook] ${eventName}: invalid JSON`)
    return json({ ok: true })
  }
  if (!['transaction.success', 'transaction.failed', 'transaction.cancelled'].includes(eventHeader)) {
    console.log(`[saspay-webhook] ${eventName}: ignored`)
    return json({ ok: true })
  }
  const data = payload?.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
    ? payload.data as Record<string, unknown> : {}
  try {
    EdgeRuntime.waitUntil(verifyAndSettle(eventName, data).catch(() => {
      console.error(`[saspay-webhook] ${eventName}: verification or settlement failed`)
    }))
  } catch {
    console.error(`[saspay-webhook] ${eventName}: background task unavailable`)
  }
  return json({ ok: true })
})
