import { useEffect, useMemo, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import { useAuth } from '../context/AuthContext'
import { useLang, pick, text } from '../context/LangContext'
import { Spinner } from '../components/PageLoader'
import ServiceBadges from '../components/ServiceBadges'
import { formatXaf, lineLabel, unitLabel } from '../lib/pricing'
import { supabase } from '../supabaseClient'

const CONSULTATION_SLUG = 'equivalence-consultation'
const CONSULTATION_TIMES = ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00']

// Storage keys must stay ASCII-safe; keep the extension so the server
// can check it against the field's accepted formats.
function safeFileName(name) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .slice(-120)
}

// Uploads a single File to the 'order-source-files' bucket and returns
// the storage path. Path is namespaced by user id so RLS storage
// policies can scope access per-customer.
async function uploadFile(userId, batchId, file) {
  const path = `${userId}/orders/${batchId}/${crypto.randomUUID()}-${safeFileName(file.name)}`
  const { error } = await supabase.storage
    .from('order-source-files')
    .upload(path, file)
  if (error) throw error
  return path
}

function filesOf(values) {
  return Object.entries(values).flatMap(([reqId, val]) => {
    const list = Array.isArray(val) ? val : val instanceof File ? [val] : []
    return list.filter((file) => file instanceof File).map((file) => ({ reqId, file }))
  })
}

export default function Cart() {
  const { items, removeItem, clearCart, pricing } = useCart()
  const { user } = useAuth()
  const { lang } = useLang()
  const navigate = useNavigate()
  const [submitting, setSubmitting] = useState(false)
  const [progress, setProgress] = useState(null) // { done, total }
  const [error, setError] = useState('')
  const [deliveryOptions, setDeliveryOptions] = useState([])
  const [deliveryCode, setDeliveryCode] = useState('pickup')
  const [address, setAddress] = useState('')
  const [consultationRequirements, setConsultationRequirements] = useState({})
  const [consultationSlots, setConsultationSlots] = useState({})
  const consultationItems = items.filter((item) => item.service.slug === CONSULTATION_SLUG)
  const hasDocumentDelivery = items.some((item) => item.service.slug !== CONSULTATION_SLUG && !item.parentCartId)

  useEffect(() => {
    let active = true
    const serviceIds = [...new Set(items.filter((item) => item.service.slug === CONSULTATION_SLUG).map((item) => item.service.id))]
    if (serviceIds.length === 0) { setConsultationRequirements({}); return () => { active = false } }
    supabase.from('service_requirements').select('id,service_id,key').in('service_id', serviceIds)
      .in('key', ['consultation_format', 'consultation_date', 'consultation_time'])
      .then(({ data }) => {
        if (!active) return
        setConsultationRequirements(Object.fromEntries((data || []).map((req) => [`${req.service_id}:${req.key}`, req.id])))
      })
    return () => { active = false }
  }, [items])

  useEffect(() => {
    let active = true
    supabase
      .from('delivery_options')
      .select('*')
      .eq('active', true)
      .order('sort_order')
      .then(({ data }) => {
        if (!active || !data?.length) return
        setDeliveryOptions(data)
        setDeliveryCode((current) => (data.some((o) => o.code === current) ? current : data[0].code))
      })
    return () => { active = false }
  }, [])

  const delivery = deliveryOptions.find((option) => option.code === deliveryCode)
  const deliveryFee = hasDocumentDelivery && delivery && !delivery.is_quote ? Number(delivery.fee_xaf) || 0 : 0
  const grandTotal = pricing.total + deliveryFee
  const fileCount = items.reduce((sum, item) => sum + filesOf(item.values).length, 0)
  const lineByCartId = useMemo(() => Object.fromEntries(pricing.lines.map((line) => [line.cartId, line])), [pricing.lines])
  const needsOriginal = items.some((item) => item.service.requires_original)

  async function handleSubmitOrder() {
    if (submitting) return
    if (!user) {
      navigate('/connexion', { state: { from: '/panier' } })
      return
    }
    if (items.length === 0) return
    for (const item of consultationItems) {
      const slot = consultationSlots[item.cartId] || {}
      if (!slot.format || !slot.date || !slot.time) {
        setError(text(lang, 'Choisissez le format, la date et l’heure souhaités pour votre consultation.', 'Choose your consultation format, preferred date, and time.'))
        return
      }
      if (!consultationRequirements[`${item.service.id}:consultation_format`] || !consultationRequirements[`${item.service.id}:consultation_date`] || !consultationRequirements[`${item.service.id}:consultation_time`]) {
        setError(text(lang, 'Les options de rendez-vous ne sont pas encore disponibles. Actualisez la page et réessayez.', 'Appointment options are not available yet. Refresh the page and try again.'))
        return
      }
    }
    if (delivery?.requires_address && address.trim().length < 8) {
      setError(text(lang, 'Indiquez une adresse de livraison complète (ville, quartier, repère, téléphone).', 'Enter a complete delivery address (city, area, landmark, phone).'))
      document.getElementById('delivery-address')?.focus()
      return
    }
    setSubmitting(true)
    setError('')
    const uploaded = []
    try {
      // Files are uploaded first, then submit_order() creates the order,
      // its items and file records in a single transaction. Prices,
      // status and the order reference are decided by the database.
      const batchId = crypto.randomUUID()
      const payload = []
      const payloadIndex = {} // cartId -> position, so add-ons can point at their parent
      setProgress({ done: 0, total: fileCount })
      for (const item of items) {
        if (item.parentCartId && payloadIndex[item.parentCartId] === undefined) continue
        const files = []
        for (const { reqId, file } of filesOf(item.values)) {
          const path = await uploadFile(user.id, batchId, file)
          uploaded.push(path)
          files.push({ requirement_id: reqId, storage_path: path, file_name: file.name })
          setProgress({ done: uploaded.length, total: fileCount })
        }
        payloadIndex[item.cartId] = payload.length
        payload.push({
          service_id: item.service.id,
          quantity: item.quantity,
          express: item.express,
          ...(item.parentCartId ? { addon_of: payloadIndex[item.parentCartId] } : {}),
          values: {
            ...sanitizeValuesForJson(item.values),
            ...(item.service.slug === CONSULTATION_SLUG ? {
              [consultationRequirements[`${item.service.id}:consultation_format`]]: consultationSlots[item.cartId]?.format,
              [consultationRequirements[`${item.service.id}:consultation_date`]]: consultationSlots[item.cartId]?.date,
              [consultationRequirements[`${item.service.id}:consultation_time`]]: consultationSlots[item.cartId]?.time
            } : {})
          },
          files
        })
      }

      const { data: order, error: orderErr } = await supabase.rpc('submit_order', {
        p_items: payload,
        p_delivery: { option: hasDocumentDelivery ? deliveryCode : 'pickup', address: hasDocumentDelivery && delivery?.requires_address ? address.trim() : null }
      })
      if (orderErr) throw orderErr

      const { error: notifyError } = await supabase.functions.invoke('submit-order', {
        body: { event: 'new_order', orderId: order.id }
      })
      if (notifyError) console.error('Order saved, but admin email notification failed:', notifyError)

      clearCart()
      navigate('/confirmation', {
        state: {
          orderId: order.id,
          orderRef: order.order_ref,
          total: order.total_xaf,
          hasQuoteItems: order.has_quote_items || order.delivery_needs_quote,
          needsOriginal
        }
      })
    } catch (e) {
      console.error(e)
      // Nothing was attached to an order: remove the uploads (best effort).
      if (uploaded.length > 0) {
        supabase.storage.from('order-source-files').remove(uploaded).catch(() => {})
      }
      const offline = /failed to fetch|network/i.test(String(e?.message || ''))
      setError(
        offline
          ? text(lang, 'Connexion internet interrompue. Vérifiez votre réseau puis réessayez : votre panier est conservé.', 'Your internet connection dropped. Check your network and try again — your cart is kept.')
          : text(lang, "Une erreur est survenue lors de l'envoi de votre commande. Réessayez.", 'Something went wrong while sending your order. Please try again.') +
            // P0001 = validation error raised by submit_order() (missing field,
            // wrong format, file too large…) — worth showing to the customer.
            (e?.code === 'P0001' && e.message ? ` (${e.message})` : '')
      )
    } finally {
      setSubmitting(false)
      setProgress(null)
    }
  }

  function handleRemove(item) {
    const name = pick(item.service, 'name', lang)
    const linked = items.filter((other) => other.parentCartId === item.cartId).length
    const question = linked > 0
      ? text(lang, `Retirer « ${name} » et ses ${linked} démarche(s) liée(s) du panier ?`, `Remove "${name}" and its ${linked} linked step(s) from the cart?`)
      : text(lang, `Retirer « ${name} » du panier ?`, `Remove "${name}" from the cart?`)
    if (!window.confirm(question)) return
    removeItem(item.cartId)
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold">{text(lang, 'Panier', 'Cart')}</h1>

      {items.length === 0 ? (
        <div className="card text-center text-slate-500">
          <p>{text(lang, 'Votre panier est vide.', 'Your cart is empty.')}</p>
          <Link to="/services" className="btn-primary mt-4 inline-flex">
            {text(lang, 'Parcourir les services', 'Browse services')}
          </Link>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
          <div className="space-y-4">
            {items.map((item) => {
              const count = filesOf(item.values).length
              const line = lineByCartId[item.cartId]
              return (
                <div key={item.cartId} className={`card hover:!translate-y-0 ${item.parentCartId ? 'ml-6 !py-3 border-dashed' : ''}`}>
                  <div className="flex flex-col items-start justify-between gap-3 sm:flex-row">
                    <div className="min-w-0 break-words">
                      {item.parentCartId && (
                        <div className="text-[11px] font-bold uppercase tracking-wide text-oasis-green-dark">↳ {text(lang, 'Démarche liée', 'Linked step')}</div>
                      )}
                      <div className="font-semibold">{pick(item.service, 'name', lang)}</div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                        {item.service.pricing_mode === 'per_unit' && <span>{line?.quantity} {unitLabel(item.service, lang, line?.quantity)}</span>}
                        {line?.express && <span className="font-semibold text-emerald-700">{text(lang, 'Express', 'Express')}</span>}
                        {count > 0 && <span>📎 {count} {text(lang, count > 1 ? 'documents joints' : 'document joint', count > 1 ? 'documents attached' : 'document attached')}</span>}
                      </div>
                      <ServiceBadges service={item.service} className="mt-2" />
                    </div>
                    <div className="flex shrink-0 items-center gap-4 sm:flex-col sm:items-end sm:gap-1">
                      <span className="font-bold text-oasis-blue">
                        {line?.needsQuote ? text(lang, 'Sur devis', 'On quote') : formatXaf(line?.total)}
                      </span>
                      <button
                        onClick={() => handleRemove(item)}
                        disabled={submitting}
                        className="text-sm text-red-500 disabled:opacity-40"
                      >
                        {text(lang, 'Retirer', 'Remove')}
                      </button>
                    </div>
                  </div>
                  {line && !line.needsQuote && line.lines.length > 1 && (
                    <details className="mt-3 text-xs text-slate-600">
                      <summary className="cursor-pointer font-semibold text-oasis-blue">{text(lang, 'Détail du prix', 'Price details')}</summary>
                      <ul className="mt-2 space-y-1">
                        {line.lines.map((part) => (
                          <li key={part.key} className="flex justify-between gap-3"><span>{lineLabel(part, lang)}</span><span>{formatXaf(part.amount)}</span></li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>
              )
            })}
            <Link to="/services" className="inline-block text-sm text-oasis-blue">
              {text(lang, '+ Ajouter un autre service', '+ Add another service')}
            </Link>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-24">
            {consultationItems.map((item) => {
              const slot = consultationSlots[item.cartId] || {}
              const setSlot = (key, value) => setConsultationSlots((current) => ({ ...current, [item.cartId]: { ...(current[item.cartId] || {}), [key]: value } }))
              return <section key={item.cartId} className="card space-y-3 hover:!translate-y-0">
                <h2 className="font-bold">{text(lang, 'Rendez-vous de consultation', 'Consultation appointment')}</h2>
                <label className="label" htmlFor={`consult-format-${item.cartId}`}>{text(lang, 'Format', 'Format')}</label>
                <select id={`consult-format-${item.cartId}`} className="input" value={slot.format || ''} onChange={(event) => setSlot('format', event.target.value)} disabled={submitting}>
                  <option value="">{text(lang, 'Choisissez un format', 'Choose a format')}</option>
                  <option value="office">{text(lang, 'À notre bureau', 'At our office')}</option>
                  <option value="zoom">Zoom</option>
                  <option value="google_meet">Google Meet</option>
                </select>
                <label className="label" htmlFor={`consult-date-${item.cartId}`}>{text(lang, 'Date souhaitée', 'Preferred date')}</label>
                <input id={`consult-date-${item.cartId}`} type="date" className="input" min={new Date().toISOString().slice(0, 10)} value={slot.date || ''} onChange={(event) => setSlot('date', event.target.value)} disabled={submitting} />
                <label className="label" htmlFor={`consult-time-${item.cartId}`}>{text(lang, 'Heure souhaitée', 'Preferred time')}</label>
                <select id={`consult-time-${item.cartId}`} className="input" value={slot.time || ''} onChange={(event) => setSlot('time', event.target.value)} disabled={submitting}>
                  <option value="">{text(lang, 'Choisissez une heure', 'Choose a time')}</option>
                  {CONSULTATION_TIMES.map((time) => <option key={time} value={time}>{time}</option>)}
                </select>
                <p className="text-xs text-slate-500">{text(lang, 'Le rendez-vous sera confirmé par notre équipe.', 'Our team will confirm the appointment.')}</p>
              </section>
            })}

            {hasDocumentDelivery && <div className="card space-y-3 hover:!translate-y-0">
              <h2 className="font-bold">{text(lang, 'Livraison', 'Delivery')}</h2>
              <div className="space-y-2">
                {deliveryOptions.map((option) => (
                  <label key={option.code} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm transition ${option.code === deliveryCode ? 'border-oasis-blue bg-oasis-blue-light/40' : 'border-slate-200'}`}>
                    <input type="radio" name="delivery" className="mt-1 accent-[#07864A]" checked={option.code === deliveryCode} onChange={() => setDeliveryCode(option.code)} disabled={submitting} />
                    <span className="min-w-0 flex-1">
                      <span className="flex justify-between gap-2 font-semibold">
                        <span>{pick(option, 'label', lang)}</span>
                        <span className="shrink-0 text-oasis-blue">
                          {option.is_quote ? text(lang, 'Sur devis', 'On quote') : Number(option.fee_xaf) > 0 ? formatXaf(option.fee_xaf) : text(lang, 'Gratuit', 'Free')}
                        </span>
                      </span>
                      {pick(option, 'description', lang) && <span className="mt-0.5 block text-xs text-slate-500">{pick(option, 'description', lang)}</span>}
                    </span>
                  </label>
                ))}
              </div>
              {delivery?.requires_address && (
                <div>
                  <label className="label" htmlFor="delivery-address">{text(lang, 'Adresse de livraison', 'Delivery address')}</label>
                  <textarea
                    id="delivery-address"
                    className="input min-h-[5rem]"
                    maxLength={500}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={text(lang, 'Ville, quartier, repère, nom et téléphone du destinataire', 'City, area, landmark, recipient name and phone')}
                  />
                </div>
              )}
            </div>}

            <div className="card space-y-2 bg-oasis-green-light/60 hover:!translate-y-0">
              <div className="flex justify-between text-sm"><span>{text(lang, 'Services', 'Services')}</span><span>{formatXaf(pricing.total)}</span></div>
              {hasDocumentDelivery && <div className="flex justify-between text-sm">
                <span>{text(lang, 'Livraison', 'Delivery')}</span>
                <span>{delivery?.is_quote ? text(lang, 'Sur devis', 'On quote') : formatXaf(deliveryFee)}</span>
              </div>}
              <div className="flex items-baseline justify-between border-t border-oasis-blue/10 pt-2">
                <span className="font-semibold">Total</span>
                <span className="text-xl font-bold text-oasis-blue">{formatXaf(grandTotal)}</span>
              </div>
              {(pricing.hasQuoteItems || delivery?.is_quote) && (
                <p className="text-xs text-amber-800">
                  {text(lang, '+ éléments sur devis (prix envoyé avant paiement)', '+ items on quote (price sent before payment)')}
                </p>
              )}
            </div>

            {needsOriginal && (
              <p className="rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-900">
                {text(lang, 'Originaux requis : nous vous contacterons.', 'Originals needed: we will contact you.')}
              </p>
            )}

            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

            <button
              onClick={handleSubmitOrder}
              disabled={submitting}
              className="btn-accent w-full"
            >
              {submitting && <Spinner className="h-4 w-4" />}
              {submitting
                ? progress && progress.total > 0 && progress.done < progress.total
                  ? text(lang, `Envoi des documents ${progress.done}/${progress.total}…`, `Uploading documents ${progress.done}/${progress.total}…`)
                  : text(lang, 'Envoi en cours…', 'Sending…')
                : text(lang, 'Soumettre la commande', 'Submit order')}
            </button>
            <p className="text-center text-xs text-slate-500">
              {user
                ? text(lang, 'Paiement Mobile Money après l’envoi.', 'Mobile Money payment after sending.')
                : text(lang, 'Connexion requise pour envoyer.', 'Sign-in required to send.')}
            </p>
          </aside>
        </div>
      )}
    </div>
  )
}

// submitted_values must be JSON-safe — strip out File/File[] objects,
// keeping only text/date/select/number answers. Files are sent separately
// (see above) with a reference to requirement_id.
function sanitizeValuesForJson(values) {
  const out = {}
  for (const [k, v] of Object.entries(values)) {
    if (v instanceof File || Array.isArray(v) || v === null || v === undefined) continue
    out[k] = v
  }
  return out
}
