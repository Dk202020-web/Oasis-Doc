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
  startingPriceLabel,
  unitLabel
} from '../lib/pricing'
import { firstSentence, hasMore } from '../lib/text'
import { getVisibleRequirements } from '../lib/requirementVisibility'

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
  const [currentStep, setCurrentStep] = useState(1)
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
      setCurrentStep(1)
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

  const visibleRequirements = useMemo(() => getVisibleRequirements(requirements, values), [requirements, values])
  const surcharge = useMemo(() => optionSurcharges(visibleRequirements, values), [visibleRequirements, values])
  const formValues = useMemo(() => Object.fromEntries(visibleRequirements.map((req) => [req.id, values[req.id]]).filter(([, value]) => value !== undefined)), [visibleRequirements, values])
  const stepAssignment = useMemo(() => {
    const configured = requirements.map((req) => Number(req.form_step) || 1)
    const hasConfiguredSteps = new Set(configured).size > 1
    if (hasConfiguredSteps || requirements.length < 6) {
      return Object.fromEntries(requirements.map((req, index) => [req.id, configured[index]]))
    }
    // Long legacy forms have no configured sections; divide their ordered fields into thirds.
    return Object.fromEntries(requirements.map((req, index) => [req.id, Math.floor(index * 3 / requirements.length) + 1]))
  }, [requirements])
  const stepNumbers = useMemo(() => [...new Set(Object.values(stepAssignment))].sort((a, b) => a - b), [stepAssignment])
  const hasStepper = stepNumbers.length > 1
  const finalStep = stepNumbers[stepNumbers.length - 1] || 1
  const currentStepRequirements = visibleRequirements.filter((req) => stepAssignment[req.id] === currentStep)
  const hasAccountValue = requirements.find((req) => req.key === 'has_account')
  const hasAccount = hasAccountValue ? values[hasAccountValue.id] : undefined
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
  function validate(scope = visibleRequirements) {
    const missing = scope.filter((req) => (req.is_required || (req.key === 'account_reference' && hasAccount === 'yes')) && isEmpty(values[req.id]))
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
    addItem(service, formValues, {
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

  function nextStep() {
    if (!validate(currentStepRequirements)) return
    setCurrentStep((step) => Math.min(finalStep, step + 1))
    document.getElementById('service-form-heading')?.focus()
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
  const bodyDelay = pick(service, 'body_delay', lang)
  const description = pick(service, 'description', lang)
  const included = lang === 'en' ? service.included_en || service.included_fr : service.included_fr || service.included_en
  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <nav className="mb-4 text-sm text-slate-500" aria-label={text(lang, 'Fil d’Ariane', 'Breadcrumb')}>
        <Link to="/services">Services</Link>
        {category && <> <span aria-hidden="true">›</span> <Link to={`/services/${category.slug}`}>{pick(category, 'name', lang)}</Link></>}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="min-w-0 space-y-6">
          <section className="card hover:!translate-y-0">
            {service.section && <p className="text-xs font-bold uppercase tracking-[.14em] text-oasis-green-dark">{pick(service.section, 'name', lang)}</p>}
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{pick(service, 'name', lang)}</h1>
            {description && <p className="mt-2 line-clamp-2 max-w-3xl text-sm leading-6 text-slate-600">{firstSentence(description, 112)}</p>}

            {included?.length > 0 && (
              <div className="mt-5 rounded-2xl bg-oasis-green-light/40 p-4">
                <h2 className="mb-3 text-xs font-bold uppercase tracking-[.14em] text-oasis-green-dark">{text(lang, 'Inclus dans ce service', 'Included in this service')}</h2>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {included.slice(0, 4).map((item) => (
                    <li key={item} className="flex items-start gap-2 text-sm leading-5 text-slate-700">
                      <svg className="mt-0.5 h-4 w-4 shrink-0 text-oasis-green" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="m3.5 8.2 3 3 6-6.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{text(lang, 'Prix', 'Price')}</div>
                <div className="text-sm font-bold text-oasis-blue">{startingPriceLabel(service, lang)}</div>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{text(lang, 'Délai', 'Timeline')}</div>
                <div className="text-sm font-bold text-slate-800">{processingLabel(service, lang)}</div>
              </div>
              {authority && (
                <div className="col-span-2 rounded-xl bg-slate-50 px-3 py-2 sm:col-span-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{text(lang, 'Délivré par', 'Issued by')}</div>
                  <div className="line-clamp-2 text-sm font-semibold text-slate-800" title={authority}>{authority}</div>
                </div>
              )}
            </div>
            <ServiceBadges service={service} className="mt-3" />

            {/* Everything beyond the essentials, folded */}
            <details className="group mt-4 rounded-xl border border-slate-200">
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-2.5 text-sm font-semibold text-oasis-blue">
                {text(lang, 'Détails du service', 'Service details')}
                <span className="text-lg leading-none transition group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <div className="space-y-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-700">
                {hasMore(description) && <p className="leading-6">{description}</p>}
                <dl className="rounded-lg bg-slate-50 px-3 py-1">
                  {authority && <InfoRow label={text(lang, 'Autorité', 'Authority')}>{authority}</InfoRow>}
                  <InfoRow label={text(lang, 'Notre délai', 'Our timeline')}>{text(lang, 'Compté après paiement et réception des pièces.', 'Counted after payment and receipt of documents.')}</InfoRow>
                  {bodyDelay && <InfoRow label={text(lang, 'Délai de l’organisme', 'Body’s processing time')}>{bodyDelay}</InfoRow>}
                  {service.requires_original && <InfoRow label={text(lang, 'Original', 'Original')}>{text(lang, 'À nous remettre : nous organisons le dépôt ou l’enlèvement.', 'To hand over: we arrange drop-off or pick-up.')}</InfoRow>}
                  {service.requires_presence && <InfoRow label={text(lang, 'Présence', 'In person')}>{text(lang, 'Une étape se fait en personne ; nous préparons tout.', 'One step is done in person; we prepare everything.')}</InfoRow>}
                  {externalNote && <InfoRow label={text(lang, 'Frais externes', 'External fees')}>{externalNote}</InfoRow>}
                </dl>
              </div>
            </details>
          </section>

          <section className="card hover:!translate-y-0">
            {!user && (
              <p className="mb-4 rounded-xl bg-oasis-blue-light/60 px-3 py-2 text-sm text-slate-700">
                {text(lang, 'Connectez-vous pour envoyer la demande.', 'Sign in to send the request.')}
              </p>
            )}

            <h2 className="mb-4 border-b border-slate-100 pb-3 text-lg font-bold text-slate-900">{text(lang, 'À fournir', 'Required')}</h2>
            {hasStepper && (
              <div className="mb-5" aria-label={text(lang, 'Progression du formulaire', 'Form progress')}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p id="service-form-heading" tabIndex={-1} className="text-sm font-bold text-oasis-blue focus:outline-none">{text(lang, `Étape ${stepNumbers.indexOf(currentStep) + 1}/${stepNumbers.length}`, `Step ${stepNumbers.indexOf(currentStep) + 1}/${stepNumbers.length}`)} · {currentStep === stepNumbers[0] ? text(lang, 'Informations générales', 'General information') : currentStep === finalStep ? text(lang, 'Documents et confirmation', 'Documents and review') : text(lang, 'Détails du dossier', 'Application details')}</p>
                  <span className="text-xs text-slate-500">{Math.round(((stepNumbers.indexOf(currentStep) + 1) / stepNumbers.length) * 100)}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin="1" aria-valuemax={stepNumbers.length} aria-valuenow={stepNumbers.indexOf(currentStep) + 1}>
                  <div className="h-full rounded-full bg-oasis-green transition-[width]" style={{ width: `${((stepNumbers.indexOf(currentStep) + 1) / stepNumbers.length) * 100}%` }} />
                </div>
                <ol className="sr-only">{stepNumbers.map((step, index) => <li key={step} aria-current={step === currentStep ? 'step' : undefined}>{text(lang, `Étape ${index + 1}`, `Step ${index + 1}`)}</li>)}</ol>
              </div>
            )}
            <div className="space-y-3">
              {currentStepRequirements.map((req) => (
                <RequirementField
                  key={req.id}
                  requirement={req}
                  value={values[req.id]}
                  onChange={(v) => setValue(req.id, v)}
                  invalid={invalidIds.includes(req.id)}
                  required={req.is_required || (req.key === 'account_reference' && hasAccount === 'yes')}
                />
              ))}
              {requirements.length === 0 && (
                <p className="text-sm text-slate-500">
                  {text(lang, 'Aucune information supplémentaire requise pour ce service.', 'No additional information is required for this service.')}
                </p>
              )}
            </div>
            {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
            {hasStepper && (
              <div className="mt-5 flex justify-between gap-3">
                <button type="button" onClick={() => { setCurrentStep((step) => Math.max(stepNumbers[0], step - 1)); setError('') }} disabled={currentStep === stepNumbers[0]} className="btn-outline min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50">{text(lang, 'Retour', 'Back')}</button>
                {currentStep < finalStep && <button type="button" onClick={nextStep} className="btn-primary min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">{text(lang, 'Suivant', 'Next')}</button>}
              </div>
            )}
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
                <p className="mb-2 text-sm font-semibold text-slate-800" title={text(lang, 'Réalisées à partir des documents de cette demande.', 'Done using this request’s documents.')}>
                  {text(lang, 'Ajouter aussi', 'Also add')}
                </p>
                <ul className="space-y-2">
                  {addons.map(({ service: addonService, recommended_for: recommendedFor }) => {
                    const checked = selectedAddons[addonService.id] !== undefined
                    const recommended = purposeValue && recommendedFor.includes(purposeValue)
                    const addonPrice = priceServiceLine(addonService, selectedAddons[addonService.id] || addonService.included_units || 1, false)
                    return (
                      <li key={addonService.id} className={`rounded-xl border p-3 text-sm transition ${checked ? 'border-oasis-blue bg-oasis-blue-light/40' : recommended ? 'border-amber-300 bg-amber-50/60' : 'border-slate-200'}`}>
                        <label className="flex cursor-pointer items-start gap-3">
                          <input type="checkbox" className="mt-1 h-4 w-4 accent-[#07864A]" checked={checked} onChange={(e) => toggleAddon(addonService, e.target.checked)} />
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
                <input type="checkbox" className="mt-1 h-4 w-4 accent-[#07864A]" checked={express} onChange={(e) => setExpress(e.target.checked)} />
                <span>
                  <span className="font-semibold">Express</span>
                  <span className="block text-xs text-slate-500">+{formatXaf(service.express_fee_xaf)} · {processingLabel(service, lang, true)}</span>
                </span>
              </label>
            )}

            {quote ? (
              <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <div className="font-bold">{text(lang, 'Tarif sur devis', 'Price on quote')}</div>
                <p className="mt-0.5 text-xs">{text(lang, 'Aucun paiement maintenant. Prix envoyé sous 24 h.', 'No payment now. Price sent within 24 h.')}</p>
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
                <p className="mt-1 text-xs text-slate-500">{text(lang, '+ livraison au choix', '+ delivery of your choice')}</p>
              </div>
            )}

            {(!hasStepper || currentStep === finalStep) && <div className="flex flex-col gap-2">
              <button onClick={() => addToCart(true)} className="btn-accent min-h-[44px] w-full">
                {quote ? text(lang, 'Demander un devis', 'Request a quote') : text(lang, 'Commander maintenant', 'Order now')}
              </button>
              <button onClick={() => addToCart(false)} className="btn-outline min-h-[44px] w-full">
                <CartIcon /> {text(lang, 'Ajouter et continuer', 'Add and continue')}
              </button>
            </div>}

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
