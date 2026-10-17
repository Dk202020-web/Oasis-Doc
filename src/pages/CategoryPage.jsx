import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useLang, pick, text } from '../context/LangContext'
import { getCategoryImageUrl } from '../lib/categoryImage'
import ServiceCard from '../components/ServiceCard'
import PageLoader from '../components/PageLoader'
import NotFound from './NotFound'

function normalize(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

export default function CategoryPage() {
  const { slug } = useParams()
  const { lang } = useLang()
  const [category, setCategory] = useState(null)
  const [sections, setSections] = useState([])
  const [state, setState] = useState('loading') // loading | ready | missing
  const [search, setSearch] = useState('')
  const categoryImage = useMemo(() => getCategoryImageUrl(category, 0), [category])

  useEffect(() => {
    let isActive = true
    setState('loading')
    setSearch('')

    async function load() {
      const { data: cat } = await supabase
        .from('categories')
        .select('*')
        .eq('slug', slug)
        .eq('is_active', true)
        .maybeSingle()
      if (!isActive) return
      if (!cat) {
        setState('missing')
        return
      }
      const { data: secs } = await supabase
        .from('service_sections')
        .select('*, services(*)')
        .eq('category_id', cat.id)
        .eq('is_active', true)
        .order('sort_order')
      if (!isActive) return
      setCategory(cat)
      setSections(
        (secs || []).map((section) => ({
          ...section,
          services: (section.services || [])
            .filter((service) => service.is_active)
            .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name_fr.localeCompare(b.name_fr))
        }))
      )
      setState('ready')
    }

    load()
    return () => { isActive = false }
  }, [slug])

  const visibleSections = useMemo(() => {
    const q = normalize(search.trim())
    return sections
      .map((section) => ({
        ...section,
        services: q
          ? section.services.filter((sv) =>
              normalize(`${sv.name_fr} ${sv.name_en} ${sv.description_fr} ${sv.description_en}`).includes(q))
          : section.services
      }))
      .filter((section) => section.services.length > 0)
  }, [sections, search])

  if (state === 'loading') return <PageLoader />
  if (state === 'missing') return <NotFound />

  const isEquivalence = category.slug === 'equivalence-diplome'

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <nav className="mb-4 text-sm text-slate-500" aria-label={text(lang, 'Fil d’Ariane', 'Breadcrumb')}>
        <Link to="/services">Services</Link> <span aria-hidden="true">›</span> {pick(category, 'name', lang)}
      </nav>

      <header className="mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-[#1F4A37] to-[#102E22] px-5 py-6 text-white shadow-[0_12px_20px_-14px_rgba(15,23,42,.35)] sm:px-8 sm:py-8">
        <div className="flex items-center gap-5">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold sm:text-3xl">{pick(category, 'name', lang)}</h1>
            {pick(category, 'description', lang) && <p className="mt-2 max-w-2xl text-sm leading-6 text-white/85">{pick(category, 'description', lang)}</p>}
            {isEquivalence && (
              <Link to="/equivalence-diplome" className="mt-4 inline-flex rounded-lg bg-white px-4 py-2.5 text-sm font-bold text-oasis-green-dark no-underline transition hover:bg-oasis-green-light">
                {text(lang, 'Guide : quelle évaluation pour mon projet ?', 'Guide: which evaluation for my plan?')}
              </Link>
            )}
          </div>
          <div className="hidden h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-white/10 ring-1 ring-white/20 sm:block">
            <img src={categoryImage} alt="" className="h-full w-full object-contain p-2" />
          </div>
        </div>
      </header>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <input
          type="search"
          className="input sm:max-w-sm"
          placeholder={text(lang, 'Rechercher un service…', 'Search a service…')}
          aria-label={text(lang, 'Rechercher un service', 'Search a service')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!search && sections.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {sections.filter((s) => s.services.length > 0).map((section) => (
              <a key={section.id} href={`#section-${section.slug || section.id}`} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 no-underline hover:border-oasis-blue hover:text-oasis-blue">
                {pick(section, 'name', lang)}
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-10">
        {visibleSections.map((section) => (
          <section key={section.id} id={`section-${section.slug || section.id}`} className="scroll-mt-28">
            <h2 className="text-lg font-bold text-slate-900">{pick(section, 'name', lang)}</h2>
            {pick(section, 'description', lang) && <p className="mt-1 max-w-3xl text-sm text-slate-600">{pick(section, 'description', lang)}</p>}
            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {section.services.map((service) => <ServiceCard key={service.id} service={service} />)}
            </div>
          </section>
        ))}
        {visibleSections.length === 0 && (
          <div className="card text-center text-slate-500">
            <p>{search ? text(lang, 'Aucun service ne correspond à votre recherche.', 'No service matches your search.') : text(lang, 'Services bientôt disponibles.', 'Services coming soon.')}</p>
            <Link to="/contact" className="btn-outline mt-4 inline-flex">{text(lang, 'Nous décrire votre besoin', 'Tell us what you need')}</Link>
          </div>
        )}
      </div>
    </div>
  )
}
