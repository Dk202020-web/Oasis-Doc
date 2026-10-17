import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useLang, pick, text } from '../context/LangContext'
import { useCart } from '../context/CartContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import RequirementField from '../components/RequirementField'
import ServiceBadges from '../components/ServiceBadges'
import PageLoader from '../components/PageLoader'
import {
  clampQuantity,
  formatXaf,
  isPerUnit,
  isQuoteService,
  lineLabel,
  optionSurcharges,
  priceServiceLine,
  withSurcharges,
  processingLabel,
  unitLabel
} from '../lib/pricing'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function CartIcon() {
  return <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 4.5h2l1.8 10.2a2 2 0 0 0 2 1.7h7.8a2 2 0 0 0 1.9-1.5l1.2-6.4H7" /><circle cx="9.5" cy="20" r="1" /><circle cx="17" cy="20" r="1" /></svg>
}

function InfoRow({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-slate-100 py-2.5 first:border-t-0 sm:flex-row sm:gap-4">
      <dt className="shrink-0 text-xs font-semibold uppercase tracking-wide text-slate-500 sm:w-40 sm:pt-0.5">{label}</dt>
      <dd className="text-sm text-slate-800">{children}</dd>
    </div>
  )
}

function isEmpty(v) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0)
}

export default function ServiceDetail() {
  const { id } = useParams()
  const { lang } = useLang()
  const { user } = useAuth()
  const { addItem } = useCart()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()

  const [service, setService] = useState(null)
  const [addons, setAddons] = useState([]) // [{ service, recommended_for }]
  const [selectedAddons, setSelectedAddons] = useState({}) // { [serviceId]: quantity }
  const [requirements, setRequirements] = useState([])
  const [values, setValues] = useState({})
  const [quantity, setQuantity] = useState(1)
  const [express, setExpress] = useState(false)
  const [invalidIds, setInvalidIds] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setLoadError(false)
      // Accept both /service/<uuid> and readable /service/<slug> links.
      const { data: sv, error: serviceError } = await supabase
        .from('services')
        .select('*, section:service_sections(id, name_fr, name_en, category:categories(slug, name_fr, name_en))')
        .eq(UUID.test(id) ? 'id' : 'slug', id)
        .maybeSingle()
      if (!active) return
      if (serviceError || !sv || !sv.is_active) {
        setService(null)
        setLoadError(true)
        setLoading(false)
        return
      }
      setService(sv)
      setQuantity(Math.max(1, sv.included_units || 1))
      setExpress(false)
      setValues({})
      const { data: reqs, error: requirementsError } = await supabase
        .from('service_requirements')
        .select('*')
        .eq('service_id', sv.id)
        .order('sort_order')
      if (!active) return
      setRequirements(reqs || [])
      // Linked procedures this service proposes (translation, MINREX…).
      const { data: links } = await supabase
        .from('service_addons')
        .select('sort_order, recommended_for, addon:services!service_addons_addon_service_id_fkey(*)')
        .eq('service_id', sv.id)
        .order('sort_order')
      if (!active) return
      setAddons((links || []).filter((link) => link.addon?.is_active).map((link) => ({ service: link.addon, recommended_for: link.recommended_for || [] })))
      setSelectedAddons({})
      setLoadError(Boolean(requirementsError))
      setLoading(false)
    }
    load()
    return () => { active = false }
  }, [id])

  const surcharge = useMemo(() => optionSurcharges(requirements, values), [requirements, values])
  const price = useMemo(() => withSurcharges(priceServiceLine(service, quantity, express), surcharge), [service, quantity, express, surcharge])

  // The value of the form's "purpose" field drives add-on recommendations.
  const purposeValue = useMemo(() => {
    const purposeField = requirements.find((req) => req.key === 'purpose' && req.type === 'select')
    return purposeField ? values[purposeField.id] || '' : ''
  }, [requirements, values])

  const addonLines = useMemo(() => addons
    .filter((addon) => selectedAddons[addon.service.id] !== undefined)
    .map((addon) => ({ addon, price: priceServiceLine(addon.service, selectedAddons[addon.service.id], false) })), [addons, selectedAddons])
  const addonsTotal = addonLines.reduce((sum, line) => sum + line.price.total, 0)
  const addonsNeedQuote = addonLines.some((line) => line.price.needsQuote)

  function toggleAddon(addonService, checked) {
    setSelectedAddons((current) => {
      const next = { ...current }
      if (checked) next[addonService.id] = Math.max(1, addonService.included_units || 1)
      else delete next[addonService.id]
      return next
    })
  }

  function setAddonQuantity(addonService, value) {
    setSelectedAddons((current) => ({ ...current, [addonService.id]: clampQuantity(addonService, value) }))
  }

  function setValue(reqId, val) {
    setValues((prev) => ({ ...prev, [reqId]: val }))
    setInvalidIds((prev) => prev.filter((reqIdInList) => reqIdInList !== reqId))
  }

  // Flags every missing required field at once and scrolls to the first.
  function validate() {
    const missing = requirements.filter((req) => req.is_required && isEmpty(values[req.id]))
    setInvalidIds(missing.map((req) => req.id))
    if (missing.length > 0) {
      const first = pick(missing[0], 'label', lang)
      setError(
        missing.length === 1
          ? text(lang, `Le champ « ${first} » est obligatoire.`, `"${first}" is required.`)
          : text(lang, `${missing.length} champs obligatoires sont à compléter.`, `${missing.length} required fields still need to be completed.`)
      )
      document
        .querySelector(`[data-requirement-id="${missing[0].id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return false
    }
    setError('')
    return true
  }

  function requireAuth() {
    if (user) return true
    navigate('/connexion', { state: { from: location.pathname } })
    return false
  }

  function addToCart(goToCart) {
    if (!service) return
    if (!requireAuth()) return
    if (!validate()) return
    addItem(service, values, {
      quantity: price.quantity,
      express: price.express,
      surcharge,
      addons: addonLines.map((line) => ({ service: line.addon.service, quantity: line.price.quantity }))
    })
    if (goToCart) {
      navigate('/panier')
    } else {
      toast.success(text(lang, 'Service ajouté au panier.', 'Service added to cart.'))
      navigate(service.section?.category?.slug ? `/services/${service.section.category.slug}` : '/services')
    }
  }

  if (loading) return <PageLoader />
  if (!service || loadError) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div role="alert" className="card text-center text-slate-600">
          {text(lang, 'Ce service est indisponible pour le moment. Réessayez plus tard.', 'This service is currently unavailable. Please try again later.')}
          <div>
            <Link to="/services" className="btn-outline mt-4 inline-flex">{text(lang, 'Voir les services', 'Browse services')}</Link>
          </div>
        </div>
      </div>
    )
  }

  const category = service.section?.category
  const quote = isQuoteService(service)
  const perUnit = isPerUnit(service)
  const authority = pick(service, 'issuing_authority', lang)
  const externalNote = pick(service, 'external_fees_note', lang)

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <nav className="mb-4 text-sm text-slate-500" aria-label={text(lang, 'Fil d’Ariane', 'Breadcrumb')}>
        <Link to="/services">Services</Link>
        {category && <> <span aria-hidden="true">›</span> <Link to={`/services/${category.slug}`}>{pick(category, 'name', lang)}</Link></>}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="min-w-0 space-y-6">
          <section className="card">
            {service.section && <p className="text-xs font-bold uppercase tracking-[.14em] text-oasis-green-dark">{pick(service.section, 'name', lang)}</p>}
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{pick(service, 'name', lang)}</h1>
            <ServiceBadges service={service} className="mt-3" />
            {pick(service, 'description', lang) && <p className="mt-3 leading-7 text-slate-600">{pick(service, 'description', lang)}</p>}
            <dl className="mt-4 rounded-xl bg-slate-50 px-4 py-1">
              {authority && <InfoRow label={text(lang, 'Autorité', 'Authority')}>{authority}</InfoRow>}
              <InfoRow label={text(lang, 'Délai indicatif', 'Typical timeline')}>
                {processingLabel(service, lang)}
                <span className="block text-xs text-slate-500">{text(lang, 'À compter de la confirmation du paiement et de la réception des pièces.', 'From payment confirmation and receipt of all documents.')}</span>
              </InfoRow>
              {service.requires_original && (
                <InfoRow label={text(lang, 'Original', 'Original')}>
                  {text(lang, 'Les documents originaux doivent nous être remis (dépôt à l’agence ou enlèvement). Nous vous contactons après la commande.', 'Original documents must be handed to us (drop-off or pick-up). We contact you after ordering.')}
                </InfoRow>
              )}
              {service.requires_presence && (
                <InfoRow label={text(lang, 'Présence', 'In person')}>
                  {text(lang, 'Une étape doit être faite par vous en personne (signature, biométrie). Nous préparons tout et vous accompagnons.', 'One step must be done by you in person (signature, biometrics). We prepare everything and guide you.')}
                </InfoRow>
              )}
              {externalNote && <InfoRow label={text(lang, 'Frais externes', 'External fees')}>{externalNote}</InfoRow>}
            </dl>
            {(lang === 'en' ? service.included_en : service.included_fr)?.length > 0 && (
              <div className="mt-4">
                <h2 className="text-sm font-bold text-slate-900">{text(lang, 'Ce qui est inclus', 'What’s included')}</h2>
                <ul className="mt-2 space-y-1.5">
                  {(lang === 'en' ? service.included_en : service.included_fr).map((line) => (
                    <li key={line} className="flex items-start gap-2 text-sm text-slate-700">
                      <span className="mt-0.5 text-oasis-green" aria-hidden="true">✓</span>
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="card">
            {!user && (
              <div className="mb-4 rounded-2xl border border-oasis-blue/20 bg-oasis-blue-light/50 p-4 text-sm text-slate-700">
                <div className="font-bold text-oasis-blue">{text(lang, 'Compte requis', 'Account required')}</div>
                <p className="mt-1 leading-6">
                  {text(lang, 'Pour soumettre une demande, créez un compte ou connectez-vous. Vous pouvez déjà consulter les pièces demandées ci-dessous.', 'To submit a request, create an account or sign in. You can already review the required documents below.')}
                </p>
              </div>
            )}

            <h2 className="mb-4 text-lg font-semibold">{text(lang, 'Informations et documents à fournir', 'Information and documents required')}</h2>
            <div className="space-y-3">
              {requirements.map((req) => (
                <RequirementField
                  key={req.id}
                  requirement={req}
                  value={values[req.id]}
                  onChange={(v) => setValue(req.id, v)}
                  invalid={invalidIds.includes(req.id)}
                />
              ))}
              {requirements.length === 0 && (
                <p className="text-sm text-slate-500">
                  {text(lang, 'Aucune information supplémentaire requise pour ce service.', 'No additional information is required for this service.')}
                </p>
              )}
            </div>
            {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
          </section>
        </div>

        <aside className="lg:sticky lg:top-24">
          <div className="card space-y-4 !p-5 hover:!translate-y-0">
            <h2 className="text-base font-bold">{text(lang, 'Votre commande', 'Your order')}</h2>

            {perUnit && (
              <div>
                <label className="label" htmlFor="service-quantity">
                  {text(lang, `Nombre de ${unitLabel(service, 'fr')}`, `Number of ${unitLabel(service, 'en')}`)}
                </label>
                <div className="flex items-center gap-2">
                  <button type="button" className="h-10 w-10 rounded-xl border border-slate-200 text-lg font-bold text-oasis-blue disabled:opacity-40" onClick={() => setQuantity((q) => clampQuantity(service, q - 1))} disabled={price.quantity <= 1} aria-label={text(lang, 'Diminuer', 'Decrease')}>−</button>
                  <input id="service-quantity" type="number" min="1" max={service.max_units} className="input w-20 text-center" value={quantity} onChange={(e) => setQuantity(e.target.value)} onBlur={() => setQuantity(clampQuantity(service, quantity))} />
                  <button type="button" className="h-10 w-10 rounded-xl border border-slate-200 text-lg font-bold text-oasis-blue disabled:opacity-40" onClick={() => setQuantity((q) => clampQuantity(service, q + 1))} disabled={price.quantity >= service.max_units} aria-label={text(lang, 'Augmenter', 'Increase')}>+</button>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {text(lang, `${service.included_units} inclus · max ${service.max_units}`, `${service.included_units} included · max ${service.max_units}`)}
                </p>
              </div>
            )}

            {addons.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-slate-800">{text(lang, 'Démarches complémentaires', 'Additional steps')}</p>
                <p className="mb-2 text-xs text-slate-500">{text(lang, 'Réalisées à partir des documents de cette demande.', 'Done using this request’s documents.')}</p>
                <ul className="space-y-2">
                  {addons.map(({ service: addonService, recommended_for: recommendedFor }) => {
                    const checked = selectedAddons[addonService.id] !== undefined
                    const recommended = purposeValue && recommendedFor.includes(purposeValue)
                    const addonPrice = priceServiceLine(addonService, selectedAddons[addonService.id] || addonService.included_units || 1, false)
                    return (
                      <li key={addonService.id} className={`rounded-xl border p-3 text-sm transition ${checked ? 'border-oasis-blue bg-oasis-blue-light/40' : recommended ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200'}`}>
                        <label className="flex cursor-pointer items-start gap-3">
                          <input type="checkbox" className="mt-1 h-4 w-4 accent-[#1F4A37]" checked={checked} onChange={(e) => toggleAddon(addonService, e.target.checked)} />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 font-semibold">
                              {pick(addonService, 'name', lang)}
                              {recommended && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">{text(lang, 'Recommandé', 'Recommended')}</span>}
                            </span>
                            <span className="block text-xs text-slate-500">
                              {addonPrice.needsQuote ? text(lang, 'Sur devis', 'On quote') : `+${formatXaf(addonPrice.total)}`} · {processingLabel(addonService, lang)}
                            </span>
                          </span>
                        </label>
                        {checked && isPerUnit(addonService) && (
                          <div className="mt-2 flex items-center gap-2 pl-7 text-xs">
                            <span className="text-slate-600">{text(lang, `Nombre de ${unitLabel(addonService, 'fr')}`, `Number of ${unitLabel(addonService, 'en')}`)}</span>
                            <input type="number" min="1" max={addonService.max_units} className="input w-20 !py-1 text-sm" value={selectedAddons[addonService.id]} onChange={(e) => setAddonQuantity(addonService, e.target.value)} />
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {service.express_available && !quote && (
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm">
                <input type="checkbox" className="mt-1 h-4 w-4 accent-[#1F4A37]" checked={express} onChange={(e) => setExpress(e.target.checked)} />
                <span>
                  <span className="font-semibold">{text(lang, 'Traitement express', 'Express processing')}</span>
                  <span className="block text-xs text-slate-500">+{formatXaf(service.express_fee_xaf)} · {processingLabel(service, lang, true)}</span>
                </span>
              </label>
            )}

            {quote ? (
              <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <div className="font-bold">{text(lang, 'Tarif sur devis', 'Price on quote')}</div>
                <p className="mt-1 text-xs leading-5">
                  {text(lang, 'Envoyez votre demande sans payer : nous étudions le dossier et vous communiquons le prix sous 24 h ouvrées. Vous ne payez qu’après acceptation.', 'Send your request without paying: we review the case and send the price within 1 business day. You only pay once you accept.')}
                </p>
              </div>
            ) : (
              <div>
                <ul className="space-y-1.5 text-sm">
                  {price.lines.map((line) => (
                    <li key={line.key} className="flex justify-between gap-3">
                      <span className="text-slate-600">{lineLabel(line, lang)}</span>
                      <span className="shrink-0 font-medium">{formatXaf(line.amount)}</span>
                    </li>
                  ))}
                </ul>
                {addonLines.map((line) => (
                  <div key={line.addon.service.id} className="mt-1.5 flex justify-between gap-3 text-sm">
                    <span className="text-slate-600">+ {pick(line.addon.service, 'name', lang)}</span>
                    <span className="shrink-0 font-medium">{line.price.needsQuote ? text(lang, 'devis', 'quote') : formatXaf(line.price.total)}</span>
                  </div>
                ))}
                <div className="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-3">
                  <span className="font-semibold">Total</span>
                  <span className="text-xl font-extrabold text-oasis-blue">{formatXaf(price.total + addonsTotal)}</span>
                </div>
                {addonsNeedQuote && <p className="mt-1 text-xs text-amber-800">{text(lang, '+ éléments sur devis', '+ items on quote')}</p>}
                <p className="mt-1 text-xs text-slate-500">{text(lang, 'Livraison choisie dans le panier.', 'Delivery chosen in the cart.')}</p>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <button onClick={() => addToCart(true)} className="btn-accent w-full">
                {quote ? text(lang, 'Demander un devis', 'Request a quote') : text(lang, 'Commander maintenant', 'Order now')}
              </button>
              <button onClick={() => addToCart(false)} className="btn-outline w-full">
                <CartIcon /> {text(lang, 'Ajouter et continuer', 'Add and continue')}
              </button>
            </div>

            {!user && (
              <div className="flex gap-2 text-sm">
                <Link to="/connexion" state={{ from: location.pathname }} className="btn-outline flex-1 !px-3 !py-1.5 text-sm">{text(lang, 'Connexion', 'Sign in')}</Link>
                <Link to="/inscription" state={{ from: location.pathname }} className="btn-primary flex-1 !px-3 !py-1.5 text-sm">{text(lang, 'Créer un compte', 'Sign up')}</Link>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
