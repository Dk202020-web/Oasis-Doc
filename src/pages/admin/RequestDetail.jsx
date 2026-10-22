import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../../supabaseClient'
import { useLang, pick, text } from '../../context/LangContext'
import { useToast } from '../../context/ToastContext'
import StatusBadges from '../../components/StatusBadges'
import PageLoader, { Spinner } from '../../components/PageLoader'
import { optionLabel } from '../../components/RequirementField'
import {
  REQUEST_STATUS_OPTIONS,
  getRequestStatus,
  getRequestStatusLabelForLang,
  isRequestDeliverableReady
} from '../../lib/requestStatus'
import { formatXaf, lineLabel, unitLabel } from '../../lib/pricing'
import { ageLabel } from '../../lib/time'

function safeFileName(name) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .slice(-120)
}

function previewType(file) {
  const name = String(file?.file_name || file?.storage_path || '').toLowerCase()
  if (/\.pdf$/.test(name)) return 'pdf'
  if (/\.(png|jpe?g|gif|webp|bmp|avif)$/.test(name)) return 'image'
  return null
}

function whatsappLinkFor(phone, orderRef) {
  const digits = String(phone || '').replace(/[^\d]/g, '')
  if (digits.length < 8) return null
  const message = `Bonjour, concernant votre commande Oasis-Doc ${orderRef || ''}.`
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}

function Panel({ title, action, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export default function RequestDetail() {
  const { id } = useParams()
  const { lang } = useLang()
  const toast = useToast()
  const [item, setItem] = useState(null)
  const [siblings, setSiblings] = useState([])
  const [loadState, setLoadState] = useState('loading') // loading | ready | missing | error
  const [requirements, setRequirements] = useState([])
  const [files, setFiles] = useState([])
  const [deliverables, setDeliverables] = useState([])
  const [preview, setPreview] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [statusDraft, setStatusDraft] = useState('pending')
  const [noteDraft, setNoteDraft] = useState('')
  const [quoteDraft, setQuoteDraft] = useState('')
  const [deliveryFeeDraft, setDeliveryFeeDraft] = useState('')

  const load = useCallback(async () => {
    const { data: it, error } = await supabase
      .from('order_items')
      .select('*, service:services(*), order:orders(id, order_ref, created_at, delivery_option, delivery_fee_xaf, delivery_address, delivery_needs_quote, delivery:delivery_options(label_fr, label_en), user:users(full_name, email, phone))')
      .eq('id', id)
      .maybeSingle()
    if (error) {
      console.error(error)
      setLoadState('error')
      return
    }
    if (!it) {
      setLoadState('missing')
      return
    }
    setItem(it)
    setStatusDraft(getRequestStatus(it))
    setNoteDraft(it.customer_note || '')
    setQuoteDraft(it.needs_quote ? '' : String(Math.round(Number(it.price_at_order) || 0)))
    setDeliveryFeeDraft(String(Math.round(Number(it.order?.delivery_fee_xaf) || 0)))

    const [{ data: reqs }, { data: fls }, { data: others }] = await Promise.all([
      supabase.from('service_requirements').select('*').eq('service_id', it.service_id).order('sort_order'),
      supabase.from('order_item_files').select('*').eq('order_item_id', id).order('created_at', { ascending: false }),
      supabase.from('order_items').select('id, status, payment_status, work_status, needs_quote, price_at_order, parent_item_id, service:services(name_fr, name_en)').eq('order_id', it.order_id).neq('id', id).order('created_at')
    ])
    setRequirements(reqs || [])
    setFiles((fls || []).filter((f) => f.kind === 'source'))
    setDeliverables((fls || []).filter((f) => f.kind === 'deliverable'))
    setSiblings(others || [])
    setLoadState('ready')
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!preview) return undefined
    function closeOnEscape(event) {
      if (event.key === 'Escape') setPreview(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [preview])

  async function saveStatus(e) {
    e.preventDefault()
    if (statusDraft === 'rejected' && !noteDraft.trim()) {
      toast.error(text(lang, 'Indiquez au client la raison du rejet dans le message.', 'Tell the customer why in the message before rejecting.'))
      return
    }
    if (item.needs_quote && ['paid', 'in_progress'].includes(statusDraft)) {
      toast.error(text(lang, 'Fixez d’abord le prix du devis.', 'Set the quote price first.'))
      return
    }
    setSaving(true)
    const { error } = await supabase
      .from('order_items')
      .update({ status: statusDraft, customer_note: noteDraft.trim() || null })
      .eq('id', id)
    setSaving(false)
    if (error) {
      console.error(error)
      toast.error(text(lang, "Impossible d'enregistrer le statut.", 'Could not save the status.'))
      return
    }
    toast.success(text(lang, 'Statut enregistré.', 'Status saved.'))
    load()
  }

  async function saveQuote(e) {
    e.preventDefault()
    const amount = Number(String(quoteDraft).replace(/[\s,]/g, ''))
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error(text(lang, 'Saisissez un montant valide en FCFA.', 'Enter a valid amount in FCFA.'))
      return
    }
    setSaving(true)
    const { error } = await supabase
      .from('order_items')
      .update({
        price_at_order: amount,
        needs_quote: false,
        quoted_at: new Date().toISOString(),
        price_breakdown: [{ key: 'quote', label_fr: 'Prix fixé sur devis', label_en: 'Price set by quote', amount }]
      })
      .eq('id', id)
    setSaving(false)
    if (error) {
      console.error(error)
      toast.error(text(lang, 'Impossible d’enregistrer le prix.', 'Could not save the price.'))
      return
    }
    toast.success(text(lang, 'Prix enregistré. Prévenez le client sur WhatsApp.', 'Price saved. Let the customer know on WhatsApp.'))
    load()
  }

  async function saveDeliveryFee(e) {
    e.preventDefault()
    const amount = Number(String(deliveryFeeDraft).replace(/[\s,]/g, ''))
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error(text(lang, 'Montant de livraison invalide.', 'Invalid delivery amount.'))
      return
    }
    const { error } = await supabase
      .from('orders')
      .update({ delivery_fee_xaf: amount, delivery_needs_quote: false })
      .eq('id', item.order.id)
    if (error) {
      console.error(error)
      toast.error(text(lang, 'Impossible d’enregistrer les frais de livraison.', 'Could not save the delivery fee.'))
      return
    }
    toast.success(text(lang, 'Frais de livraison enregistrés.', 'Delivery fee saved.'))
    load()
  }

  async function openFile(bucket, file) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(file.storage_path, 60, { download: file.file_name || true })
    if (error || !data?.signedUrl) {
      console.error(error)
      toast.error(text(lang, 'Fichier introuvable ou inaccessible.', 'File not found or not accessible.'))
      return
    }
    window.location.assign(data.signedUrl)
  }

  async function previewFile(bucket, file) {
    setPreviewLoading(true)
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(file.storage_path, 5 * 60)
    setPreviewLoading(false)
    if (error || !data?.signedUrl) {
      console.error(error)
      toast.error(text(lang, 'Preview indisponible pour le moment.', 'Preview unavailable right now.'))
      return
    }
    setPreview({ ...file, bucket, url: data.signedUrl, type: previewType(file) })
  }

  async function handleDeliverable(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setUploading(true)
    try {
      const path = `${item.order_id}/${id}/${Date.now()}-${safeFileName(file.name)}`
      const { error: upErr } = await supabase.storage
        .from('order-deliverables')
        .upload(path, file)
      if (upErr) throw upErr

      const { error: insertErr } = await supabase.from('order_item_files').insert({
        order_item_id: id,
        storage_path: path,
        file_name: file.name,
        uploaded_by: 'admin',
        kind: 'deliverable'
      })
      if (insertErr) throw insertErr

      if (!isRequestDeliverableReady(getRequestStatus(item))) {
        const { error: statusErr } = await supabase.from('order_items').update({ status: 'available' }).eq('id', id)
        if (statusErr) throw statusErr
      }

      const { error: notifyError } = await supabase.functions.invoke('submit-order', {
        body: { event: 'deliverable_ready', orderItemId: id }
      })
      if (notifyError) {
        console.error('Document uploaded, but customer email notification failed:', notifyError)
        toast.info(text(lang, 'Document livré, mais l’email au client a échoué. Prévenez-le sur WhatsApp.', 'Document delivered, but the customer email failed. Let them know on WhatsApp.'))
      } else {
        toast.success(text(lang, 'Document livré et client notifié par email.', 'Document delivered and customer emailed.'))
      }
      load()
    } catch (err) {
      console.error(err)
      toast.error(text(lang, "Échec de l'envoi du fichier.", 'File upload failed.'))
    } finally {
      setUploading(false)
    }
  }

  if (loadState === 'loading') return <PageLoader />
  if (loadState !== 'ready') {
    return (
      <div className="card text-center text-slate-600">
        <p>
          {loadState === 'missing'
            ? text(lang, 'Cette demande est introuvable.', 'This request could not be found.')
            : text(lang, 'Impossible de charger la demande.', 'Could not load the request.')}
        </p>
        <Link to="/admin/requests" className="btn-outline mt-4 inline-flex">{text(lang, '← Retour aux demandes', '← Back to requests')}</Link>
      </div>
    )
  }

  const requirementById = Object.fromEntries(requirements.map((req) => [req.id, req]))
  function fieldLabel(reqId) {
    const req = requirementById[reqId]
    return req ? pick(req, 'label', lang) : text(lang, 'Champ supprimé', 'Deleted field')
  }
  function fieldValue(reqId, value) {
    const req = requirementById[reqId]
    if (req?.type === 'select') return optionLabel(req, value, lang)
    if (req?.type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00`).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR')
    return String(value)
  }

  const currentStatus = getRequestStatus(item)
  const customer = item.order?.user
  const whatsapp = whatsappLinkFor(customer?.phone, item.order?.order_ref)
  const dirty = statusDraft !== currentStatus || (noteDraft.trim() || null) !== (item.customer_note || null)
  const breakdown = Array.isArray(item.price_breakdown) ? item.price_breakdown : []
  const parentItem = item.parent_item_id ? siblings.find((s) => s.id === item.parent_item_id) : null
  const orderTotal = Number(item.price_at_order || 0) + siblings.reduce((sum, s) => sum + Number(s.price_at_order || 0), 0) + Number(item.order?.delivery_fee_xaf || 0)

  return (
    <div>
      <Link to="/admin/requests" className="mb-3 inline-block text-sm text-oasis-blue">
        {text(lang, '← Toutes les demandes', '← All requests')}
      </Link>

      <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">{pick(item.service, 'name', lang)}</h1>
            {item.is_express && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold uppercase text-emerald-700 ring-1 ring-emerald-200">Express</span>}
            {item.needs_quote && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold uppercase text-amber-700 ring-1 ring-amber-200">{text(lang, 'Devis à établir', 'Quote needed')}</span>}
          </div>
          {parentItem && (
            <p className="mt-1 text-sm">
              ↳ {text(lang, 'Démarche liée à', 'Linked step of')}{' '}
              <Link to={`/admin/requests/${parentItem.id}`} className="font-semibold">{pick(parentItem.service, 'name', lang)}</Link>
              <span className="text-slate-500"> — {text(lang, 'utilise ses informations et documents', 'uses its information and documents')}</span>
            </p>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
            <span className="font-mono">{item.order?.order_ref}</span>
            <span>· {text(lang, 'reçue', 'received')} {ageLabel(item.created_at, lang)}</span>
            {item.quantity > 1 && <span>· {item.quantity} {unitLabel(item.service, lang, item.quantity)}</span>}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="font-semibold text-slate-800">{customer?.full_name || '—'}</span>
            {customer?.email && <a href={`mailto:${customer.email}`}>{customer.email}</a>}
            {customer?.phone && <span className="text-slate-600">{customer.phone}</span>}
            {whatsapp && (
              <a href={whatsapp} target="_blank" rel="noreferrer" className="rounded-full bg-oasis-green-light px-2 py-0.5 text-xs font-semibold text-oasis-green-dark">
                WhatsApp
              </a>
            )}
          </div>
        </div>
        <div className="shrink-0 lg:w-72">
          <StatusBadges item={item} variant="full" />
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="min-w-0 space-y-6">
          <Panel title={text(lang, 'Informations soumises', 'Submitted information')}>
            <dl className="space-y-2 text-sm">
              {Object.entries(item.submitted_values || {}).map(([k, v]) => (
                <div key={k} className="flex flex-col gap-1 border-b border-slate-50 pb-2 sm:flex-row sm:justify-between sm:gap-6">
                  <dt className="text-slate-500">{fieldLabel(k)}</dt>
                  <dd className="whitespace-pre-wrap break-words font-medium sm:text-right">{fieldValue(k, v)}</dd>
                </div>
              ))}
              {Object.keys(item.submitted_values || {}).length === 0 && (
                <p className="text-slate-400">{text(lang, 'Aucune donnée texte soumise.', 'No text data submitted.')}</p>
              )}
            </dl>
          </Panel>

          <Panel title={text(lang, 'Fichiers du client', 'Customer files')}>
            <ul className="space-y-2 text-sm">
              {files.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 break-words">
                    <span className="text-slate-500">{fieldLabel(f.requirement_id)}</span> — {f.file_name}
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    {previewType(f) && (
                      <button type="button" onClick={() => previewFile('order-source-files', f)} disabled={previewLoading} className="font-semibold text-oasis-blue disabled:opacity-50">
                        {text(lang, 'Aperçu', 'Preview')}
                      </button>
                    )}
                    <button type="button" onClick={() => openFile('order-source-files', f)} className="font-semibold text-oasis-blue">
                      {text(lang, 'Télécharger', 'Download')}
                    </button>
                  </span>
                </li>
              ))}
              {files.length === 0 && <li className="text-slate-400">{text(lang, 'Aucun fichier soumis.', 'No files submitted.')}</li>}
            </ul>
          </Panel>

          <Panel title={text(lang, 'Livraison du document final', 'Final document delivery')}>
            {deliverables.length > 0 && (
              <ul className="mb-4 space-y-2 text-sm">
                {deliverables.map((f, index) => (
                  <li key={f.id} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 break-words">
                      {f.file_name}
                      {index === 0 && <span className="ml-2 rounded-full bg-oasis-green-light px-2 py-0.5 text-xs font-semibold text-oasis-green-dark">{text(lang, 'version actuelle', 'current')}</span>}
                      <span className="ml-2 text-xs text-slate-400">{new Date(f.created_at).toLocaleString(lang === 'en' ? 'en-GB' : 'fr-FR')}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      {previewType(f) && (
                        <button type="button" onClick={() => previewFile('order-deliverables', f)} disabled={previewLoading} className="font-semibold text-oasis-blue disabled:opacity-50">
                          {text(lang, 'Aperçu', 'Preview')}
                        </button>
                      )}
                      <button type="button" onClick={() => openFile('order-deliverables', f)} className="font-semibold text-oasis-blue">
                        {text(lang, 'Télécharger', 'Download')}
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <label className="label" htmlFor="deliverable-input">
              {deliverables.length > 0
                ? text(lang, 'Remplacer par une nouvelle version (le client est notifié)', 'Replace with a new version (the customer is notified)')
                : text(lang, 'Téléverser le scan du document final (passe en « Disponible » et notifie le client)', 'Upload the final document scan (sets "Available" and notifies the customer)')}
            </label>
            <div className="flex items-center gap-3">
              <input id="deliverable-input" type="file" onChange={handleDeliverable} disabled={uploading} className="text-sm" />
              {uploading && <Spinner className="h-5 w-5 text-oasis-blue" />}
            </div>
          </Panel>
        </div>

        <div className="space-y-6">
          <form onSubmit={saveStatus}>
            <Panel title={text(lang, 'Statut & message', 'Status & message')} action={<span className="text-xs text-slate-500">{getRequestStatusLabelForLang(currentStatus, lang)}</span>}>
              <div className="space-y-3">
                <div>
                  <label className="label" htmlFor="request-status">{text(lang, 'Statut', 'Status')}</label>
                  <select id="request-status" className="input" value={statusDraft} onChange={(e) => setStatusDraft(e.target.value)}>
                    {REQUEST_STATUS_OPTIONS.map((status) => (
                      <option key={status.value} value={status.value}>
                        {lang === 'en' ? status.labelEn : status.labelFr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="request-note">{text(lang, 'Message visible par le client', 'Message shown to the customer')}</label>
                  <textarea
                    id="request-note"
                    className="input min-h-[5rem]"
                    maxLength={1000}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder={text(lang, 'Obligatoire en cas de rejet. Ex. : le scan de l’acte est illisible.', 'Required when rejecting. E.g. the certificate scan is unreadable.')}
                  />
                </div>
                <button disabled={saving || !dirty} className="btn-primary w-full">
                  {saving && <Spinner className="h-4 w-4" />}
                  {text(lang, 'Enregistrer', 'Save')}
                </button>
              </div>
            </Panel>
          </form>

          <Panel title={text(lang, 'Prix', 'Price')}>
            {item.needs_quote ? (
              <form onSubmit={saveQuote} className="space-y-2">
                <p className="text-sm text-amber-800">{text(lang, 'Service sur devis : fixez le prix après étude du dossier.', 'Service on quote: set the price after reviewing the case.')}</p>
                <label className="label" htmlFor="quote-amount">{text(lang, 'Montant (FCFA)', 'Amount (FCFA)')}</label>
                <input id="quote-amount" type="number" min="1" className="input" value={quoteDraft} onChange={(e) => setQuoteDraft(e.target.value)} />
                <button disabled={saving} className="btn-accent w-full">{text(lang, 'Valider le devis', 'Confirm quote')}</button>
              </form>
            ) : (
              <>
                <ul className="space-y-1.5 text-sm">
                  {breakdown.map((line, index) => (
                    <li key={`${line.key}-${index}`} className="flex justify-between gap-3">
                      <span className="text-slate-600">{lineLabel(line, lang)}</span>
                      <span>{formatXaf(line.amount)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex justify-between border-t border-slate-100 pt-2 font-semibold">
                  <span>{text(lang, 'Total de la ligne', 'Line total')}</span>
                  <span className="text-oasis-blue">{formatXaf(item.price_at_order)}</span>
                </div>
                {item.quoted_at && <p className="mt-1 text-xs text-slate-500">{text(lang, 'Prix fixé sur devis', 'Price set by quote')} · {new Date(item.quoted_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR')}</p>}
              </>
            )}
          </Panel>

          <Panel title={text(lang, 'Commande & livraison', 'Order & delivery')}>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">{text(lang, 'Mode', 'Mode')}</span>
                <span className="text-right font-medium">{item.order?.delivery ? pick(item.order.delivery, 'label', lang) : item.order?.delivery_option || '—'}</span>
              </div>
              {item.order?.delivery_address && (
                <div>
                  <span className="text-slate-500">{text(lang, 'Adresse', 'Address')}</span>
                  <p className="mt-0.5 whitespace-pre-wrap rounded-lg bg-slate-50 p-2">{item.order.delivery_address}</p>
                </div>
              )}
              <form onSubmit={saveDeliveryFee} className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="label" htmlFor="delivery-fee">
                    {text(lang, 'Frais de livraison (FCFA)', 'Delivery fee (FCFA)')}
                    {item.order?.delivery_needs_quote && <span className="ml-1 text-amber-700">· {text(lang, 'à fixer', 'to set')}</span>}
                  </label>
                  <input id="delivery-fee" type="number" min="0" className="input" value={deliveryFeeDraft} onChange={(e) => setDeliveryFeeDraft(e.target.value)} />
                </div>
                <button className="btn-outline !py-2.5 text-sm">OK</button>
              </form>
              {siblings.length > 0 && (
                <div className="border-t border-slate-100 pt-2">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{text(lang, 'Autres services de la commande', 'Other services in this order')}</p>
                  <ul className="space-y-1">
                    {siblings.map((s) => (
                      <li key={s.id} className="flex items-center justify-between gap-2">
                        <Link to={`/admin/requests/${s.id}`} className="min-w-0 truncate">
                          {s.parent_item_id === item.id && '↳ '}
                          {pick(s.service, 'name', lang)}
                        </Link>
                        <span className="shrink-0 text-xs text-slate-500">{s.needs_quote ? text(lang, 'devis', 'quote') : formatXaf(s.price_at_order)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold">
                <span>{text(lang, 'Total commande', 'Order total')}</span>
                <span>{formatXaf(orderTotal)}</span>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      {preview && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 p-3 sm:p-6"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setPreview(null) }}
        >
          <section role="dialog" aria-modal="true" aria-label={text(lang, 'Aperçu du fichier', 'File preview')} className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
              <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{preview.file_name}</h2>
              <a href={preview.url} target="_blank" rel="noreferrer" className="shrink-0 text-sm font-semibold text-oasis-blue">
                {text(lang, 'Ouvrir dans un nouvel onglet', 'Open in new tab')}
              </a>
              <button type="button" onClick={() => openFile(preview.bucket, preview)} className="shrink-0 text-sm font-semibold text-oasis-blue">
                {text(lang, 'Télécharger', 'Download')}
              </button>
              <button type="button" onClick={() => setPreview(null)} className="shrink-0 rounded-lg px-2 py-1 text-xl leading-none text-slate-500 hover:bg-slate-100" aria-label={text(lang, 'Fermer', 'Close')}>
                ×
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-2 sm:p-4">
              {preview.type === 'image' ? (
                <img src={preview.url} alt={preview.file_name} className="mx-auto max-h-[calc(94vh-6rem)] max-w-full object-contain" />
              ) : (
                <iframe src={preview.url} title={preview.file_name} className="h-[75vh] min-h-[24rem] w-full rounded-lg bg-white" />
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
