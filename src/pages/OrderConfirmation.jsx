import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { buildWhatsAppLink, DEFAULT_CONTACTS, fetchWhatsAppContacts, getPrimaryContact } from '../lib/whatsapp'
import { useLang, text } from '../context/LangContext'
import { useToast } from '../context/ToastContext'

const STORAGE_KEY = 'oasis_last_order'

function CheckIcon() {
  return <svg className="h-10 w-10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="m8.5 12 2.3 2.3 4.8-5" /></svg>
}

// Router state is lost on reload; keep the last confirmation for this tab
// so a refresh does not hide the reference the customer needs to pay.
function readConfirmation(state) {
  if (state?.orderRef) {
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state)) } catch { /* storage unavailable */ }
    return state
  }
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null') || {}
  } catch {
    return {}
  }
}

export default function OrderConfirmation() {
  const location = useLocation()
  const navigate = useNavigate()
  const { lang } = useLang()
  const toast = useToast()
  const [{ orderId, orderRef, total, hasQuoteItems, needsOriginal }] = useState(() => readConfirmation(location.state))
  const [contacts, setContacts] = useState(DEFAULT_CONTACTS)
  const [network, setNetwork] = useState('mtn_cm')
  const [phone, setPhone] = useState('')
  const [attemptId, setAttemptId] = useState('')
  const [paymentStatus, setPaymentStatus] = useState('idle')
  const [paymentError, setPaymentError] = useState('')
  const [checkoutUrl, setCheckoutUrl] = useState('')
  const [startingPayment, setStartingPayment] = useState(false)

  useEffect(() => {
    if (!orderRef) {
      navigate('/', { replace: true })
      return
    }

    let mounted = true

    fetchWhatsAppContacts().then((data) => {
      if (mounted) setContacts(data)
    })

    return () => {
      mounted = false
    }
  }, [orderRef, navigate])

  const primaryContact = getPrimaryContact(contacts)

  useEffect(() => {
    if (!attemptId || paymentStatus !== 'waiting') return
    let active = true
    const startedAt = Date.now()
    let timer
    const poll = async () => {
      if (!active) return
      if (Date.now() - startedAt >= 180000) {
        setPaymentStatus('timedout')
        return
      }
      const { data, error } = await supabase.functions.invoke('smart-endpoint', { body: { attempt_id: attemptId } })
      if (!active) return
      if (!error && data) {
        if (data.status === 'SUCCESS') {
          setPaymentStatus(data.order_paid ? 'success' : 'review')
          return
        }
        if (data.status === 'FAILED' || data.status === 'CANCELLED') {
          setPaymentStatus('failed')
          return
        }
      }
      timer = setTimeout(poll, 4000)
    }
    timer = setTimeout(poll, 4000)
    return () => { active = false; clearTimeout(timer) }
  }, [attemptId, paymentStatus])

  async function startPayment() {
    if (startingPayment) return
    if (!/^\+237\d{9}$/.test(phone.trim())) {
      setPaymentError(text(lang, 'Entrez un numéro camerounais au format +237XXXXXXXXX.', 'Enter a Cameroon phone number in +237XXXXXXXXX format.'))
      return
    }
    setStartingPayment(true)
    setPaymentError('')
    try {
      const paymentRequest = {
        body: { order_id: orderId, network, phone: phone.trim() }
      }
      let result = await supabase.functions.invoke('super-service', paymentRequest)
      // A backgrounded browser can keep an expired access token even though
      // the refresh token is still valid. The payment function checks the
      // session before creating an attempt or contacting SasPay, so retrying
      // once after a 401 cannot duplicate a provider transaction.
      if (result.error?.context?.status === 401 || result.error?.status === 401) {
        const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession()
        if (refreshError || !refreshed.session) throw new Error('SESSION_REFRESH_REQUIRED')
        result = await supabase.functions.invoke('super-service', paymentRequest)
      }
      const { data, error } = result
      if (error || !data?.attempt_id) throw error || new Error('Payment could not start')
      setAttemptId(data.attempt_id)
      if (data.checkout_url) {
        setCheckoutUrl(data.checkout_url)
        window.open(data.checkout_url, '_blank', 'noopener,noreferrer')
      }
      setPaymentStatus('waiting')
    } catch (error) {
      // Supabase function errors carry the safe JSON response in `context`.
      // Show the actual server reason instead of hiding every failure behind
      // the same generic checkout message.
      let detail = ''
      const status = error?.context?.status || error?.status
      if (typeof error?.context?.clone === 'function') {
        try {
          const body = await error.context.clone().json()
          if (typeof body?.error === 'string') detail = body.error
        } catch { /* non-JSON response */ }
      }
      if (error?.message === 'SESSION_REFRESH_REQUIRED') {
        setPaymentError(text(lang, 'Votre session a expire. Reconnectez-vous puis reessayez le paiement.', 'Your session expired. Sign in again, then retry payment.'))
        return
      }
      console.error('[payment] Could not start payment', { status, detail: detail || undefined })
      setPaymentError(detail
        ? `${text(lang, 'Erreur de paiement', 'Payment error')}${status ? ` (${status})` : ''}: ${detail}`
        : text(lang, 'Le paiement n’a pas pu démarrer. Consultez les journaux Supabase de create-payment.', 'Payment could not start. Check the Supabase create-payment function logs.'))
    } finally {
      setStartingPayment(false)
    }
  }

  function retryPayment() {
    setAttemptId('')
    setCheckoutUrl('')
    setPaymentStatus('idle')
    setPaymentError('')
  }

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(orderRef)
      toast.success(text(lang, 'Référence copiée.', 'Reference copied.'))
    } catch {
      toast.info(orderRef)
    }
  }

  if (!orderRef) return null

  return (
    <div className="mx-auto max-w-lg px-4 py-16 text-center">
      <div className="card">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-oasis-green-light text-oasis-green-dark"><CheckIcon /></div>
        <h1 className="text-xl font-bold">
          {text(lang, 'Votre demande a bien été reçue', 'Your request has been received')}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {hasQuoteItems
            ? text(lang, 'Nous étudions votre demande et vous envoyons le devis avant tout paiement.', 'We are reviewing your request and will send the quote before any payment.')
            : text(lang, 'Elle est en attente de paiement.', 'It is awaiting payment.')}
        </p>

        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="text-xs uppercase tracking-[.16em] text-slate-500">
            {text(lang, 'Référence de commande', 'Order reference')}
          </div>
          <div className="mt-1 flex items-center justify-center gap-3">
            <span className="font-mono text-lg font-semibold text-oasis-blue">{orderRef}</span>
            <button type="button" onClick={copyReference} className="rounded-lg px-2 py-1 text-xs font-semibold text-oasis-blue ring-1 ring-oasis-blue/30 hover:bg-oasis-blue-light">
              {text(lang, 'Copier', 'Copy')}
            </button>
          </div>
          {total != null && Number.isFinite(Number(total)) && (
            <div className="mt-2 text-sm text-slate-600">
              {hasQuoteItems ? text(lang, 'Montant connu à ce stade', 'Amount known so far') : text(lang, 'Montant à régler', 'Amount to pay')} : <strong>{Number(total).toLocaleString('fr-FR')} FCFA</strong>
              {hasQuoteItems && <span className="block text-xs text-amber-800">{text(lang, '+ éléments sur devis, communiqués sous 24 h ouvrées', '+ items on quote, sent within 1 business day')}</span>}
            </div>
          )}
        </div>

        {!hasQuoteItems && orderId && (
          <section className="mt-6 rounded-xl border border-oasis-green/20 bg-white p-4 text-left">
            <h2 className="font-bold text-slate-900">{text(lang, 'Payer par Mobile Money', 'Pay with Mobile Money')}</h2>
            {paymentStatus === 'idle' && (
              <div className="mt-3 space-y-3">
                <div>
                  <label className="label" htmlFor="payment-network">{text(lang, 'Réseau', 'Network')}</label>
                  <select id="payment-network" className="input" value={network} onChange={(event) => setNetwork(event.target.value)}>
                    <option value="mtn_cm">MTN Mobile Money</option>
                    <option value="orange_cm">Orange Money</option>
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="payment-phone">{text(lang, 'Numéro Mobile Money', 'Mobile Money number')}</label>
                  <input id="payment-phone" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="+237XXXXXXXXX" value={phone} onChange={(event) => setPhone(event.target.value)} />
                </div>
                {paymentError && <p role="alert" className="text-sm text-red-600">{paymentError}</p>}
                <button type="button" onClick={startPayment} disabled={startingPayment} className="btn-accent min-h-[44px] w-full">
                  {startingPayment ? text(lang, 'Envoi en cours…', 'Starting payment…') : text(lang, 'Payer maintenant', 'Pay now')}
                </button>
              </div>
            )}
            {paymentStatus === 'waiting' && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{text(lang, 'Confirmez sur votre téléphone avec votre code PIN', 'Confirm on your phone with your PIN')}</p>}
            {paymentStatus === 'success' && <p role="status" className="mt-3 rounded-lg bg-green-50 p-3 text-sm font-semibold text-green-800">{text(lang, 'Paiement confirmé. Merci.', 'Payment confirmed. Thank you.')}</p>}
            {paymentStatus === 'review' && <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{text(lang, 'Paiement reçu. Notre équipe vérifie le montant avant de confirmer la commande.', 'Payment received. Our team is reviewing the amount before confirming the order.')}</p>}
            {paymentStatus === 'failed' && <div role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800"><p>{text(lang, 'Le paiement a échoué.', 'Payment failed.')}</p><button type="button" onClick={retryPayment} className="mt-2 font-semibold underline">{text(lang, 'Réessayer', 'Try again')}</button></div>}
            {paymentStatus === 'timedout' && <div role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><p>{text(lang, 'Le paiement est toujours en attente. Nous confirmerons dès réception.', 'Payment is still pending. We will confirm when it is received.')}</p><button type="button" onClick={() => setPaymentStatus('waiting')} className="mt-2 font-semibold underline">{text(lang, 'Continuer la vérification', 'Continue checking')}</button></div>}
            {checkoutUrl && <a className="mt-2 block break-all text-sm text-oasis-blue underline" href={checkoutUrl} target="_blank" rel="noreferrer">{text(lang, 'Ouvrir la page de paiement', 'Open payment page')}</a>}
          </section>
        )}

        <div className="mt-6 rounded-lg bg-oasis-green-light p-4 text-left text-sm text-slate-700">
          <p className="font-semibold">{text(lang, 'Prochaines étapes', 'Next steps')}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            {hasQuoteItems && <li>{text(lang, 'Attendez notre devis (WhatsApp et « Mes commandes ») avant de payer.', 'Wait for our quote (WhatsApp and "My orders") before paying.')}</li>}
            <li>{text(lang, 'Effectuez le paiement par Mobile Money.', 'Pay by Mobile Money.')}</li>
            <li>
              {text(lang, 'Envoyez la preuve de paiement sur WhatsApp au', 'Send the proof of payment on WhatsApp to')}{' '}
              <span className="font-semibold">{primaryContact.number}</span>{' '}
              {text(lang, 'en indiquant votre référence.', 'with your reference.')}
            </li>
            {needsOriginal && <li>{text(lang, 'Préparez vos documents originaux : nous vous contactons pour organiser leur dépôt ou leur enlèvement.', 'Get your original documents ready: we will contact you to arrange drop-off or pick-up.')}</li>}
            <li>{text(lang, 'Suivez l’avancement dans « Mes commandes » : vous serez notifié par email dès que votre document est prêt.', 'Follow progress in "My orders": you will be emailed as soon as your document is ready.')}</li>
          </ol>
        </div>

        <a
          href={buildWhatsAppLink(orderRef, primaryContact.number, lang)}
          target="_blank"
          rel="noreferrer"
          className="btn-accent mt-6 w-full"
        >
          {text(lang, 'Ou payer manuellement sur WhatsApp', 'Or pay manually on WhatsApp')}
        </a>

        <Link to="/mes-commandes" className="mt-3 block text-sm text-oasis-blue">
          {text(lang, 'Voir mes commandes', 'View my orders')}
        </Link>
      </div>
    </div>
  )
}
