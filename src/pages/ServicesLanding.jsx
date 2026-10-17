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
    const highlights = [...services.filter((s) => s.is_featured), ...services.filter((s) => !s.is_featured)].slice(0, 3)
    return { category, services, highlights }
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
          <p className="mt-4 leading-7 text-slate-600">
            {text(lang, 'État civil, justice, légalisation, voyage, traduction et équivalences : choisissez votre démarche, joignez vos pièces, nous nous occupons du reste.', 'Civil status, justice, legalisation, travel, translation and equivalences: choose your procedure, attach your documents, we handle the rest.')}
          </p>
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
                <article key={category.id} className="flex flex-col overflow-hidden rounded-2xl bg-white shadow-[0_12px_20px_-14px_rgba(15,23,42,.35)] ring-1 ring-slate-200/80">
                  <div className="bg-gradient-to-br from-[#1F4A37] to-[#102E22] px-5 py-5 text-white">
                    <div className="flex items-center gap-4">
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl font-extrabold tracking-[-.025em]">{pick(category, 'name', lang)}</h2>
                        <p className="mt-1 text-xs font-semibold text-white/80">
                          {services.length} {text(lang, services.length > 1 ? 'services' : 'service', services.length > 1 ? 'services' : 'service')}
                        </p>
                      </div>
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-white/10 ring-1 ring-white/20">
                        <img src={getCategoryImageUrl(category, index)} alt="" className="h-full w-full object-contain p-2" loading="lazy" />
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    {pick(category, 'description', lang) && <p className="text-sm leading-6 text-slate-600">{pick(category, 'description', lang)}</p>}
                    <ul className="mt-4 space-y-2.5">
                      {highlights.map((service) => (
                        <li key={service.id}>
                          <Link className="group flex items-start justify-between gap-3 text-sm no-underline" to={serviceUrl(service)}>
                            <span className="line-clamp-1 text-slate-700 group-hover:text-oasis-blue">{pick(service, 'name', lang)}</span>
                            <span className="shrink-0 text-xs font-extrabold text-oasis-blue">{startingPriceLabel(service, lang)}</span>
                          </Link>
                        </li>
                      ))}
                      {services.length === 0 && <li className="text-sm text-slate-400">{text(lang, 'Services bientôt disponibles.', 'Services coming soon.')}</li>}
                    </ul>
                    <div className="mt-auto pt-5">
                      <Link
                        to={`/services/${category.slug}`}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-oasis-blue px-4 py-3 text-sm font-extrabold text-white no-underline transition hover:bg-oasis-blue-dark"
                      >
                        {text(lang, 'Voir tous les services', 'View all services')}
                        <Arrow />
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <section className="mt-12 grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-oasis-sage bg-white p-6">
                <h2 className="text-lg font-extrabold text-slate-900">{text(lang, 'Document non listé ?', 'Document not listed?')}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {text(lang, 'Chaque catégorie propose une demande « sur devis » : décrivez votre besoin, nous revenons vers vous sous 24 h ouvrées.', 'Each category offers an “on quote” request: describe your need and we reply within 1 business day.')}
                </p>
                <Link to="/contact" className="btn-outline mt-4 inline-flex">{text(lang, 'Nous écrire', 'Write to us')}</Link>
              </div>
              <div className="rounded-2xl border border-oasis-sage bg-oasis-green-light/60 p-6">
                <h2 className="text-lg font-extrabold text-slate-900">{text(lang, 'Document pour l’étranger ?', 'Document for use abroad?')}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {text(lang, 'Le Cameroun n’applique pas l’apostille : légalisation par l’autorité émettrice, puis MINREX, puis ambassade. Nous gérons toute la chaîne.', 'Cameroon does not use the apostille: legalisation by the issuing authority, then MINREX, then the embassy. We handle the whole chain.')}
                </p>
                <Link to="/services/legalisation" className="btn-primary mt-4 inline-flex">{text(lang, 'Voir la légalisation', 'See legalisation')}</Link>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
