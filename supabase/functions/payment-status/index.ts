import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...cors, 'Content-Type': 'application/json' }
})

function apiBase(key: string) {
  if (key.startsWith('sk_live_')) return 'https://api.saspay.me/api/v1'
  if (key.startsWith('sk_test_')) return 'https://sandbox-api.saspay.me/api/v1'
  return ''
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    if (Deno.env.get('SASPAY_ENABLED') !== 'true') return json({ error: 'Online payment is unavailable' }, 503)
    const authorization = req.headers.get('Authorization')
    if (!authorization) return json({ error: 'Sign in required' }, 401)
    const url = Deno.env.get('SUPABASE_URL')!
    const token = authorization.replace(/^Bearer\s+/i, '')
    const authClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!)
    const { data: authData, error: authError } = await authClient.auth.getUser(token)
    if (authError || !authData.user) return json({ error: 'Invalid session' }, 401)
    const input = await req.json().catch(() => null)
    const attemptId = typeof input?.attempt_id === 'string' ? input.attempt_id : ''
    if (!attemptId) return json({ error: 'attempt_id is required' }, 400)

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: attempt, error: attemptError } = await admin.from('payment_attempts')
      .select('id,order_id,amount,status,created_at,provider,provider_transaction_id,failure_reason,order:orders!inner(user_id,payment_status)')
      .eq('id', attemptId).maybeSingle()
    if (attemptError || !attempt || attempt.order?.user_id !== authData.user.id) return json({ error: 'Payment attempt not found' }, 404)

    let result = { status: attempt.status, order_paid: attempt.order.payment_status === 'paid', needs_review: attempt.failure_reason?.startsWith('needs review') || false }
    const ageSeconds = (Date.now() - Date.parse(attempt.created_at)) / 1000
    if (attempt.status === 'PENDING' && attempt.provider_transaction_id && ageSeconds >= 30) {
      const key = Deno.env.get('SASPAY_API_KEY') || ''
      const base = apiBase(key)
      if (!base) return json({ error: 'SasPay key is missing or invalid' }, 503)
      try {
        const verifyResponse = await fetch(`${base}/payments/${encodeURIComponent(attempt.provider_transaction_id)}/verify/`, {
          headers: { Authorization: `Bearer ${key}` }
        })
        if (verifyResponse.ok) {
          const body = await verifyResponse.json().catch(() => ({}))
          const verified = body?.data ?? body
          if (['SUCCESS', 'FAILED', 'CANCELLED'].includes(verified?.status)) {
            const { data: settled, error: settleError } = await admin.rpc('settle_saspay_payment', {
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
            result = settled
          }
        } else {
          console.error(`[payment-status] SasPay verify failed (${verifyResponse.status})`)
        }
      } catch {
        console.error('[payment-status] verification unavailable; attempt remains pending')
      }
    }

    return json({ attempt_id: attempt.id, ...result })
  } catch {
    console.error('[payment-status] request failed')
    return json({ error: 'Payment status is temporarily unavailable' }, 500)
  }
})
