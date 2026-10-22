import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useLang, pick, text } from '../context/LangContext'
import { getCategoryImageUrl } from '../lib/categoryImage'
import { serviceUrl, startingPriceLabel } from '../lib/pricing'
import ServiceCard from '../components/ServiceCard'
import EquivalenceSpotlight from '../components/EquivalenceSpotlight'
import PageLoader from '../components/PageLoader'

function Arrow() {
  return <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3.5 10h12M11 4.5 16.5 10 11 15.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

function normalize(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

export default function ServicesLanding() {
  const { lang } = useLang()
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  useEffect(() => {
    let isActive = true
    supabase
      .from('categories')
      .select('*, service_sections(*, services(*))')
      .eq('is_active', true)
      .order('sort_order')
      .then(({ data }) => {
        if (!isActive) return
        setCategories(data || [])
        setLoading(false)
      })
    return () => { isActive = false }
  }, [])

  // Flatten to active services, remembering their section for display.
  const catalogue = useMemo(() => categories.map((category) => {
    const services = (category.service_sections || [])
      .filter((section) => section.is_active !== false)
      .sort((a, b) => a.sort_order - b.sort_order)
      .flatMap((section) => (section.services || [])
        .filter((service) => service.is_active)
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        .map((service) => ({ ...service, section })))
    return { category, services, highlights: services.slice(0, 3) }
  }), [categories])

  const results = useMemo(() => {
    const q = normalize(search.trim())
    if (q.length < 2) return null
    return catalogue
      .flatMap(({ services }) => services)
      .filter((service) => normalize(`${service.name_fr} ${service.name_en} ${service.description_fr} ${service.description_en} ${service.section?.name_fr} ${service.section?.name_en}`).includes(q))
  }, [catalogue, search])

  return (
    <div className="bg-oasis-bg pb-20 pt-10 sm:pt-14">
      <div className="mx-auto max-w-6xl px-4 md:px-6">
        <div className="mx-auto mb-8 max-w-2xl text-center">
          <p className="text-xs font-extrabold uppercase tracking-[.16em] text-oasis-green-dark">{text(lang, 'Catalogue', 'Catalogue')}</p>
          <h1 className="mt-3 text-3xl font-extrabold tracking-[-.04em] text-slate-900 sm:text-4xl">
            {text(lang, 'Toutes vos démarches, au même endroit.', 'All your procedures, in one place.')}
          </h1>
          <input
            type="search"
            className="input mx-auto mt-6 max-w-lg !py-3"
            placeholder={text(lang, 'Rechercher : casier judiciaire, WES, passeport, traduction…', 'Search: criminal record, WES, passport, translation…')}
            aria-label={text(lang, 'Rechercher un service', 'Search a service')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {loading ? (
          <PageLoader />
        ) : results ? (
          <section aria-live="polite">
            <p className="mb-4 text-sm text-slate-500">
              {text(lang, `${results.length} résultat(s)`, `${results.length} result(s)`)}
            </p>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {results.map((service) => <ServiceCard key={service.id} service={service} showSection />)}
            </div>
            {results.length === 0 && (
              <div className="card text-center text-slate-500">
                <p>{text(lang, 'Aucun service trouvé. Décrivez-nous votre besoin : nous traitons aussi les demandes sur mesure.', 'No service found. Tell us what you need: we also handle custom requests.')}</p>
                <Link to="/contact" className="btn-outline mt-4 inline-flex">{text(lang, 'Nous contacter', 'Contact us')}</Link>
              </div>
            )}
          </section>
        ) : (
          <>
            <EquivalenceSpotlight compact />

            <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {catalogue.map(({ category, services, highlights }, index) => (
                <article key={category.id} className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-[0_12px_20px_-14px_rgba(15,23,42,.35)] ring-1 ring-slate-200/80 transition-all duration-300 hover:-translate-y-1 hover:ring-2 hover:ring-oasis-green/40 hover:shadow-xl focus-within:-translate-y-1 focus-within:ring-2 focus-within:ring-oasis-green/40 motion-reduce:transform-none">
                  <div className="bg-gradient-to-br from-[#07864A] to-[#166534] px-5 py-5 text-white">
                    <div className="flex items-center gap-4">
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl font-extrabold tracking-[-.025em]">{pick(category, 'name', lang)}</h2>
                        <p className="mt-1 text-xs font-semibold text-white/80">
                          {services.length} {text(lang, services.length > 1 ? 'services' : 'service', services.length > 1 ? 'services' : 'service')}
                        </p>
                      </div>
                      <img src={getCategoryImageUrl(category, index)} alt="" className="h-[3.75rem] w-[3.75rem] max-w-none shrink-0 object-contain drop-shadow-[0_3px_8px_rgba(0,0,0,.16)]" loading="lazy" />
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    {highlights.length > 0 ? (
                      <ul className="divide-y divide-slate-100">
                        {highlights.map((service) => (
                          <li key={service.id}>
                            <Link className="group flex items-start justify-between gap-3 py-2.5 text-sm no-underline" to={serviceUrl(service)}>
                              <span className="line-clamp-1 text-slate-700 group-hover:text-oasis-blue">{pick(service, 'name', lang)}</span>
                              <span className="shrink-0 text-xs font-extrabold text-oasis-blue">{startingPriceLabel(service, lang)}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-slate-500">{text(lang, 'Services bient\u00f4t disponibles.', 'Services coming soon.')}</p>
                    )}
                    <div className="mt-auto pt-4">
                      <Link
                        to={`/services/${category.slug}`}
                        className="flex w-full items-center justify-between rounded-xl border border-oasis-green/20 bg-oasis-green-light/40 px-4 py-3 text-sm font-bold text-oasis-green-dark no-underline transition hover:border-oasis-green/40 hover:bg-oasis-green-light"
                      >
                        {text(lang, 'Voir tous les services', 'View all services')}
                        <Arrow />
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <section className="mt-10 grid gap-3 sm:grid-cols-2">
              <Link to="/contact" className="flex items-center justify-between gap-3 rounded-2xl border border-oasis-sage bg-white px-5 py-4 text-inherit no-underline transition hover:border-oasis-blue">
                <span><span className="block font-bold text-slate-900">{text(lang, 'Document non listé ?', 'Document not listed?')}</span><span className="text-sm text-slate-500">{text(lang, 'Devis sous 24 h.', 'Quote within 24 h.')}</span></span>
                <span className="text-oasis-blue" aria-hidden="true">→</span>
              </Link>
              <Link to="/services/legalisation" className="flex items-center justify-between gap-3 rounded-2xl border border-oasis-sage bg-oasis-green-light/60 px-5 py-4 text-inherit no-underline transition hover:border-oasis-blue">
                <span><span className="block font-bold text-slate-900">{text(lang, 'Document pour l’étranger ?', 'Document for use abroad?')}</span><span className="text-sm text-slate-500">{text(lang, 'Légalisation, MINREX, ambassade.', 'Legalisation, MINREX, embassy.')}</span></span>
                <span className="text-oasis-blue" aria-hidden="true">→</span>
              </Link>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
