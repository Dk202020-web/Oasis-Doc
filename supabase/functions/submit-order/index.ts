import { serve } from 'https://deno.land/std@0.192.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// Download links sent by email stop working after 48 hours, so a forwarded
// email does not expose the documents for long.
const LINK_TTL_SECONDS = 60 * 60 * 48
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://oasis-doc.com').replace(/\/$/, '')

// Comma-separated list of origins allowed to call this function, e.g.
// "https://oasis-doc.pages.dev,http://localhost:5173". Unset = any origin.
const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

function corsHeaders(req: Request) {
  const origin = req.headers.get('Origin') || ''
  const allowOrigin = allowedOrigins.length === 0
    ? '*'
    : allowedOrigins.includes(origin) ? origin : allowedOrigins[0]
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin'
  }
}

async function sendEmail(to: string, subject: string, text: string) {
  const apiKey = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('EMAIL_FROM')
  if (!apiKey || !from) throw new Error('Email is not configured: set RESEND_API_KEY and EMAIL_FROM')
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text })
  })
  if (!response.ok) throw new Error(`Email provider error (${response.status}): ${await response.text()}`)
}

serve(async (req) => {
  const headers = corsHeaders(req)
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' }
  })

  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const authorization = req.headers.get('Authorization')
    if (!authorization) return json({ error: 'Authorization required' }, 401)
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const token = authorization.replace(/^Bearer\s+/i, '')
    const authClient = createClient(supabaseUrl, anonKey)
    const { data: authData, error: authError } = await authClient.auth.getUser(token)
    if (authError || !authData.user) return json({ error: 'Invalid session' }, 401)

    const supabase = createClient(supabaseUrl, serviceRoleKey)
    const { data: profile } = await supabase.from('users').select('role').eq('id', authData.user.id).single()
    const isAdmin = profile?.role === 'admin'
    const body = await req.json().catch(() => ({}))
    const { event, orderId, orderItemId } = body || {}
    const { data: settings } = await supabase.from('settings').select('key,value').in('key', ['admin_email'])
    const adminEmail = settings?.find((row) => row.key === 'admin_email')?.value?.trim()

    if (event === 'new_order') {
      if (!orderId) return json({ error: 'orderId is required' }, 400)
      const { data: order, error } = await supabase
        .from('orders').select('id,order_ref,user_id,admin_notified_at,user:users(full_name,email,phone),delivery_option,delivery_fee_xaf,delivery_address,delivery_needs_quote,order_items(price_at_order,quantity,is_express,needs_quote,service:services(name_fr,name_en,unit_label_fr),order_item_files(storage_path,file_name,kind))')
        .eq('id', orderId).single()
      if (error || !order) return json({ error: 'Order not found' }, 404)
      if (order.user_id !== authData.user.id && !isAdmin) return json({ error: 'Forbidden' }, 403)
      if (!adminEmail) return json({ error: 'Set admin_email in Admin Settings first' }, 400)

      // Claim the notification atomically so repeated calls send one email.
      const { data: claimed } = await supabase
        .from('orders')
        .update({ admin_notified_at: new Date().toISOString() })
        .eq('id', orderId)
        .is('admin_notified_at', null)
        .select('id')
      if (!claimed || claimed.length === 0) return json({ ok: true, alreadyNotified: true })

      try {
        const serviceLines: string[] = []
        let total = 0
        for (const item of order.order_items || []) {
          total += Number(item.price_at_order || 0)
          const details = [
            item.quantity > 1 ? `${item.quantity} ${item.service?.unit_label_fr || 'unités'}` : null,
            item.is_express ? 'EXPRESS' : null,
            item.needs_quote ? 'DEVIS À ÉTABLIR' : `${Number(item.price_at_order || 0).toLocaleString('fr-FR')} FCFA`
          ].filter(Boolean).join(' · ')
          serviceLines.push(`- ${item.service?.name_fr || item.service?.name_en || 'Service'} (${details})`)
          for (const file of item.order_item_files || []) {
            if (file.kind !== 'source') continue
            const { data: signed } = await supabase.storage.from('order-source-files').createSignedUrl(file.storage_path, LINK_TTL_SECONDS, { download: file.file_name || true })
            if (signed?.signedUrl) serviceLines.push(`  ${file.file_name || 'Document'} (lien valable 48 h): ${signed.signedUrl}`)
          }
        }
        await sendEmail(adminEmail, `Nouvelle demande ${order.order_ref}`, `Nouvelle demande reçue.\nRéférence: ${order.order_ref}\nClient: ${order.user?.full_name || ''}\nEmail: ${order.user?.email || ''}\nTéléphone: ${order.user?.phone || '—'}\nLivraison: ${order.delivery_option || 'pickup'}${order.delivery_needs_quote ? ' (tarif à fixer)' : ` (${Number(order.delivery_fee_xaf || 0).toLocaleString('fr-FR')} FCFA)`}${order.delivery_address ? `\nAdresse: ${order.delivery_address}` : ''}\nTotal : ${(total + Number(order.delivery_fee_xaf || 0)).toLocaleString('fr-FR')} FCFA\n\nServices et documents:\n${serviceLines.join('\n')}\n\nLes liens ci-dessus sont privés et valables 48 h. Après ce délai, ouvrez la demande dans le panneau administrateur : ${SITE_URL}/admin/requests`)
      } catch (sendError) {
        // Release the claim so a later retry can send the email.
        await supabase.from('orders').update({ admin_notified_at: null }).eq('id', orderId)
        throw sendError
      }
      return json({ ok: true })
    }

    if (event === 'deliverable_ready') {
      if (!isAdmin) return json({ error: 'Admin access required' }, 403)
      if (!orderItemId) return json({ error: 'orderItemId is required' }, 400)
      const { data: item, error } = await supabase.from('order_items')
        .select('id,order:orders(order_ref,user:users(full_name,email)),service:services(name_fr,name_en),order_item_files(storage_path,file_name,kind,created_at)')
        .eq('id', orderItemId).single()
      if (error || !item) return json({ error: 'Request not found' }, 404)
      const file = (item.order_item_files || [])
        .filter((entry: any) => entry.kind === 'deliverable')
        .sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at)))[0]
      const recipient = item.order?.user?.email
      if (!file || !recipient) return json({ error: 'Deliverable or customer email is missing' }, 400)
      const { data: signed, error: signedError } = await supabase.storage.from('order-deliverables').createSignedUrl(file.storage_path, LINK_TTL_SECONDS, { download: file.file_name || true })
      if (signedError || !signed?.signedUrl) throw signedError || new Error('Could not create secure download link')
      await sendEmail(recipient, `Votre document est prêt – ${item.order?.order_ref}`, `Bonjour ${item.order?.user?.full_name || ''},\n\nVotre document pour le service ${item.service?.name_fr || item.service?.name_en || ''} est prêt. Téléchargez-le avec ce lien sécurisé (valable 48 h) :\n${signed.signedUrl}\n\nVous pouvez aussi le retrouver à tout moment dans « Mes commandes » : ${SITE_URL}/mes-commandes\n\nRéférence: ${item.order?.order_ref}`)
      return json({ ok: true })
    }

    return json({ error: 'Unknown event' }, 400)
  } catch (err) {
    console.error(err)
    return json({ error: 'Notification failed' }, 500)
  }
})
