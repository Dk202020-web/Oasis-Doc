import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useAuth } from '../context/AuthContext'
import { useLang, pick, text } from '../context/LangContext'
import { useToast } from '../context/ToastContext'
import StatusBadges from '../components/StatusBadges'
import PageLoader from '../components/PageLoader'
import { getRequestStatus, isRequestDeliverableReady } from '../lib/requestStatus'
import { buildWhatsAppLink, DEFAULT_CONTACTS, fetchWhatsAppContacts, getPrimaryContact } from '../lib/whatsapp'
import { formatXaf, unitLabel } from '../lib/pricing'

// Main requests in order, each followed by the steps linked to it.
function groupLinkedItems(items) {
  const byDate = [...(items || [])].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  const ids = new Set(byDate.map((item) => item.id))
  const roots = byDate.filter((item) => !item.parent_item_id || !ids.has(item.parent_item_id))
  return roots.flatMap((root) => [root, ...byDate.filter((item) => item.parent_item_id === root.id)])
}

function latestDeliverable(files) {
  return (files || [])
    .filter((f) => f.kind === 'deliverable')
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
}

export default function MyOrders() {
  const { user } = useAuth()
  const { lang } = useLang()
  const toast = useToast()
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [contacts, setContacts] = useState(DEFAULT_CONTACTS)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!user) { setLoading(false); return }
    let active = true
    setLoading(true)
    supabase
      .from('orders')
      .select('*, delivery:delivery_options(label_fr, label_en), order_items(*, service:services(*), order_item_files(*))')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (!active) return
        setOrders(data || [])
        setLoadError(Boolean(error))
        setLoading(false)
      })
    fetchWhatsAppContacts().then((data) => { if (active) setContacts(data) })
    return () => { active = false }
  }, [user, reloadKey])

  async function downloadDeliverable(file) {
    const { data, error } = await supabase.storage
      .from('order-deliverables')
      .createSignedUrl(file.storage_path, 60, { download: file.file_name || true })
    if (error || !data?.signedUrl) {
      console.error(error)
      toast.error(text(lang, 'Téléchargement impossible pour le moment. Réessayez.', 'Download unavailable right now. Please try again.'))
      return
    }
    window.location.assign(data.signedUrl)
  }

  const primaryContact = getPrimaryContact(contacts)

  if (loading) return <PageLoader label={text(lang, 'Chargement des commandes…', 'Loading orders…')} />

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold">{text(lang, 'Mes commandes', 'My orders')}</h1>

      {loadError && (
        <div role="alert" className="card mb-4 flex flex-col items-start gap-3 text-sm text-red-600 sm:flex-row sm:items-center sm:justify-between">
          <span>{text(lang, 'Impossible de charger vos commandes.', 'Could not load your orders.')}</span>
          <button type="button" className="btn-outline !py-1.5 text-sm" onClick={() => setReloadKey((k) => k + 1)}>
            {text(lang, 'Réessayer', 'Retry')}
          </button>
        </div>
      )}
      {!loadError && orders.length === 0 && (
        <div className="card text-center text-slate-500">
          <p>{text(lang, "Vous n'avez pas encore de commande.", "You don't have any orders yet.")}</p>
          <Link to="/services" className="btn-primary mt-4 inline-flex">{text(lang, 'Découvrir les services', 'Explore services')}</Link>
        </div>
      )}

      <div className="space-y-6">
        {orders.map((order) => {
          const orderItems = groupLinkedItems(order.order_items)
          const total = orderItems.reduce((sum, item) => sum + Number(item.price_at_order || 0), 0) + Number(order.delivery_fee_xaf || 0)
          const quotePending = orderItems.some((item) => item.needs_quote && getRequestStatus(item) !== 'rejected') || order.delivery_needs_quote
          const awaitingPayment = !quotePending && orderItems.some((item) => getRequestStatus(item) === 'pending')
          return (
            <div key={order.id} className="card">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <span className="break-all font-mono font-semibold">
                  {order.order_ref}
                </span>
                <span className="text-xs text-slate-500">
                  {new Date(order.created_at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR')} · {formatXaf(total)}{quotePending && ` + ${text(lang, 'devis', 'quote')}`}
                </span>
              </div>
              <div className="space-y-3">
                {orderItems.map((item) => {
                  const deliverable = latestDeliverable(item.order_item_files)
                  const status = getRequestStatus(item)
                  return (
                    <div key={item.id} className={`border-t border-slate-100 pt-3 ${item.parent_item_id ? 'pl-5' : ''}`}>
                      <div className="flex flex-col items-start justify-between gap-2 sm:flex-row sm:items-center">
                        <span>
                          {item.parent_item_id && <span className="text-slate-400">↳ </span>}
                          {pick(item.service, 'name', lang)}
                          <span className="block text-xs text-slate-500">
                            {item.quantity > 1 && `${item.quantity} ${unitLabel(item.service, lang, item.quantity)} · `}
                            {item.is_express && `${text(lang, 'Express', 'Express')} · `}
                            {item.needs_quote
                              ? <span className="font-semibold text-amber-700">{text(lang, 'Devis en préparation', 'Quote in preparation')}</span>
                              : formatXaf(item.price_at_order)}
                          </span>
                        </span>
                        <div className="flex flex-wrap items-center gap-3">
                          <StatusBadges item={item} />
                          {isRequestDeliverableReady(status) && deliverable && (
                            <button
                              onClick={() => downloadDeliverable(deliverable)}
                              className="btn-primary !px-3 !py-1.5 text-sm"
                            >
                              {text(lang, 'Télécharger', 'Download')}
                            </button>
                          )}
                        </div>
                      </div>
                      {item.customer_note && (
                        <p className={`mt-2 rounded-lg p-3 text-sm ${status === 'rejected' ? 'bg-rose-50 text-rose-800' : 'bg-slate-50 text-slate-700'}`}>
                          <span className="font-semibold">{text(lang, 'Message de l’équipe', 'Message from our team')} : </span>
                          {item.customer_note}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
              {order.delivery_option && (
                <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
                  {text(lang, 'Livraison', 'Delivery')} : {order.delivery ? pick(order.delivery, 'label', lang) : order.delivery_option}
                  {' · '}{order.delivery_needs_quote ? text(lang, 'tarif sur devis', 'price on quote') : formatXaf(order.delivery_fee_xaf)}
                </p>
              )}
              {quotePending && (
                <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                  {text(lang, 'Nous préparons votre devis : il apparaîtra ici et vous sera envoyé sur WhatsApp. Ne payez pas avant de l’avoir reçu.', 'We are preparing your quote: it will appear here and be sent on WhatsApp. Do not pay before receiving it.')}
                </p>
              )}
              {awaitingPayment && (
                <div className="mt-4 flex flex-col gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between">
                  <span>{text(lang, 'En attente de paiement : envoyez votre preuve sur WhatsApp.', 'Awaiting payment: send your proof on WhatsApp.')}</span>
                  <a
                    href={buildWhatsAppLink(order.order_ref, primaryContact.number, lang)}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-accent !px-3 !py-1.5 text-sm"
                  >
                    WhatsApp
                  </a>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
