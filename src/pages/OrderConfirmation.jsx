import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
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
  const [{ orderRef, total, hasQuoteItems, needsOriginal }] = useState(() => readConfirmation(location.state))
  const [contacts, setContacts] = useState(DEFAULT_CONTACTS)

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
          {text(lang, 'Continuer sur WhatsApp', 'Continue on WhatsApp')}
        </a>

        <Link to="/mes-commandes" className="mt-3 block text-sm text-oasis-blue">
          {text(lang, 'Voir mes commandes', 'View my orders')}
        </Link>
      </div>
    </div>
  )
}
