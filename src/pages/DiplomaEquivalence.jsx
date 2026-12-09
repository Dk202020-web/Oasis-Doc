import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useLang, text } from '../context/LangContext'
import ServiceCard from '../components/ServiceCard'
import PageLoader from '../components/PageLoader'
import { EQUIVALENCE_DESTINATIONS } from '../components/EquivalenceSpotlight'
import { CAD_TO_XAF, cadToXaf, formatXaf } from '../lib/pricing'

// Guided entry point for diploma recognition: pick a destination, see the
// right official body in one line, then order the matching services
// (priced and tracked like every other catalogue service).
const GUIDES = {
  'diplomes-camerounais': {
    services: [],
    fr: ['Équivalence de votre diplôme camerounais, au tarif de l’établissement qui l’a délivré.', 'Constitution du dossier, traitement et envoi à l’organisme destinataire (WES, ENIC-NARIC, université…).'],
    en: ['Equivalence of your Cameroonian diploma, at the tariff of the institution that issued it.', 'File preparation, processing and shipment to the receiving body (WES, ENIC-NARIC, university…).']
  },
  canada: {
    services: ['eca-wes-canada', 'eca-autres-organismes', 'reconnaissance-professionnelle-canada'],
    fr: ['Évaluation des diplômes pour l’immigration canadienne (IRCC) avec WES, ICAS, IQAS, CES ou ICES.', 'Nous préparons et suivons votre dossier. Pour une profession réglementée, consultez le service de reconnaissance professionnelle.'],
    en: ['Diploma assessment for Canadian immigration (IRCC) through WES, ICAS, IQAS, CES or ICES.', 'We prepare and follow your file. For a regulated profession, see the professional recognition service.']
  },
  australie: {
    services: ['evaluation-australie'],
    fr: ['Évaluation de vos diplômes pour l’Australie, à partir de 31 500 FCFA par document.', 'Nous préparons et suivons votre dossier pour l’immigration, les études ou l’emploi. Les frais de l’organisme sont réglés directement auprès de celui-ci.'],
    en: ['Evaluation of your diplomas for Australia, from 31,500 FCFA per document.', 'We prepare and follow your file for immigration, study or work. The assessing body’s fees are paid directly to it.']
  },
  quebec: {
    services: ['evaluation-comparative-quebec'],
    fr: ['Évaluation comparative du MIFI, pour l’emploi au Québec.', 'Ne remplace pas l’EDE fédérale d’Entrée express.'],
    en: ['MIFI comparative evaluation, for jobs in Québec.', 'Does not replace the federal ECA for Express Entry.']
  },
  france: {
    services: ['enic-naric-france', 'campus-france-etudes'],
    fr: ['Emploi : attestation ENIC-NARIC. Études : Campus France.', 'L’attestation ENIC-NARIC est facultative mais très demandée par les employeurs.'],
    en: ['Jobs: ENIC-NARIC statement. Studies: Campus France.', 'The ENIC-NARIC statement is optional but often requested by employers.']
  },
  belgique: {
    services: ['equivalence-belgique'],
    fr: ['Équivalence de la Fédération Wallonie-Bruxelles.', 'Exigée pour certaines inscriptions et professions.'],
    en: ['Wallonia-Brussels Federation equivalence.', 'Required for some enrolments and professions.']
  },
  allemagne: {
    services: ['zab-allemagne'],
    fr: ['Statement of Comparability de la ZAB.', 'Utile si votre établissement n’est pas classé dans la base anabin.'],
    en: ['ZAB Statement of Comparability.', 'Useful if your institution is not rated in the anabin database.']
  },
  'royaume-uni': {
    services: ['uk-enic'],
    fr: ['Statement of Comparability de UK ENIC.', 'Pour l’emploi, les études et certains visas.'],
    en: ['UK ENIC Statement of Comparability.', 'For jobs, studies and some visas.']
  },
  'etats-unis': {
    services: ['evaluation-usa'],
    fr: ['Évaluation par un membre NACES (WES, ECE…).', 'Les universités demandent souvent l’évaluation « cours par cours ».'],
    en: ['Evaluation by a NACES member (WES, ECE…).', 'Universities often ask for a course-by-course evaluation.']
  },
  cameroun: {
    services: ['equivalence-minesup'],
    fr: ['Équivalence du MINESUP pour un diplôme obtenu à l’étranger.', 'Après authentification du diplôme et avis de la Commission nationale.'],
    en: ['MINESUP equivalence for a diploma obtained abroad.', 'After the diploma is authenticated and reviewed by the National Commission.']
  }
}

const STEPS = [
  { fr: 'Rassembler', en: 'Gather', detailFr: 'Diplômes, relevés, pièce d’identité', detailEn: 'Diplomas, transcripts, ID' },
  { fr: 'Légaliser', en: 'Legalise', detailFr: 'Autorité émettrice, puis MINREX', detailEn: 'Issuing authority, then MINREX' },
  { fr: 'Traduire', en: 'Translate', detailFr: 'Si la langue l’exige', detailEn: 'If the language requires it' },
  { fr: 'Déposer & suivre', en: 'File & follow', detailFr: 'Jusqu’au résultat', detailEn: 'Until the result' }
]

// Agency tariff sections (0016): one service per issuing institution.
const TARIFF_SECTIONS = ['eq-cameroun-etablissements', 'eq-bts-diplomes']
const normalize = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const PREPARATION = ['releves-officiels-pli-scelle', 'legalisation-diplome-superieur', 'legalisation-minrex', 'traduction-en-fr', 'duplicata-diplome', 'authentification-diplome']

export default function DiplomaEquivalence() {
  const { lang } = useLang()
  const { hash } = useLocation()
  const [services, setServices] = useState({})
  const [loading, setLoading] = useState(true)
  const [destination, setDestination] = useState(() => {
    const id = hash.replace('#', '')
    return GUIDES[id] ? id : 'diplomes-camerounais'
  })
  const [tariffs, setTariffs] = useState([])
  const [query, setQuery] = useState('')
  const [cadAmount, setCadAmount] = useState('')

  useEffect(() => {
    const id = hash.replace('#', '')
    if (GUIDES[id]) {
      setDestination(id)
      document.getElementById('destinations')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [hash])

  useEffect(() => {
    let active = true
    const slugs = [...new Set([...Object.values(GUIDES).flatMap((guide) => guide.services), ...PREPARATION, 'equivalence-consultation'])]
    supabase
      .from('services')
      .select('*, section:service_sections(name_fr, name_en)')
      .in('slug', slugs)
      .eq('is_active', true)
      .then(({ data }) => {
        if (!active) return
        setServices(Object.fromEntries((data || []).map((service) => [service.slug, service])))
        setLoading(false)
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    supabase
      .from('services')
      .select('*, section:service_sections!inner(slug, name_fr, name_en)')
      .in('section.slug', TARIFF_SECTIONS)
      .eq('is_active', true)
      .order('sort_order')
      .then(({ data }) => { if (active) setTariffs(data || []) })
    return () => { active = false }
  }, [])

  const filteredTariffs = useMemo(() => {
    const needle = normalize(query).trim()
    if (!needle) return tariffs
    return tariffs.filter((service) => normalize(`${service.name_fr} ${service.name_en} ${service.slug}`).includes(needle))
  }, [tariffs, query])

  const guide = GUIDES[destination]
  const [summary, detail] = lang === 'en' ? guide.en : guide.fr
  const guideServices = useMemo(() => guide.services.map((slug) => services[slug]).filter(Boolean), [guide, services])
  const preparation = useMemo(() => PREPARATION.map((slug) => services[slug]).filter(Boolean), [services])
  const consultation = services['equivalence-consultation']

  return (
    <div className="bg-oasis-bg pb-16">
      <section>
        <img
          src="/Banner.webp"
          srcSet="/Banner-1280.webp 1280w, /Banner.webp 2560w"
          sizes="100vw"
          alt={text(lang, 'Équivalence de diplômes : vos diplômes camerounais, reconnus à l’étranger', 'Diploma equivalence: your Cameroonian diplomas, recognised abroad')}
          width={2560}
          height={960}
          fetchPriority="high"
          decoding="async"
          className="h-auto w-full"
        />
      </section>

      <div className="mx-auto max-w-6xl px-4">
        <ol className="-mt-7 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STEPS.map((step, index) => (
            <li key={step.fr} className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-[0_12px_24px_-18px_rgba(22,101,52,.45)] ring-1 ring-slate-200/80">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-oasis-blue text-sm font-bold text-white">{index + 1}</span>
              <span className="min-w-0">
                <span className="block text-sm font-bold text-slate-900">{lang === 'en' ? step.en : step.fr}</span>
                <span className="block truncate text-xs text-slate-500">{lang === 'en' ? step.detailEn : step.detailFr}</span>
              </span>
            </li>
          ))}
        </ol>

        <section id="destinations" className="mt-10 scroll-mt-24">
          <h2 className="text-2xl font-bold text-slate-900">{text(lang, 'Votre destination', 'Your destination')}</h2>
          <div className="mt-4 flex flex-wrap gap-2" role="tablist">
            {EQUIVALENCE_DESTINATIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={destination === item.id}
                onClick={() => setDestination(item.id)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${destination === item.id ? 'bg-oasis-blue text-white shadow' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:ring-oasis-blue'}`}
              >
                <span aria-hidden="true">{item.flag}</span>
                {lang === 'en' ? item.en : item.fr}
              </button>
            ))}
          </div>

          <div className="mt-4 rounded-2xl bg-white p-5 ring-1 ring-slate-200/80" role="tabpanel">
            <p className="font-semibold text-slate-900">{summary}</p>
            <p className="mt-1 text-sm text-slate-500">{detail}</p>
            {destination === 'canada' && (
              <div className="mt-4 max-w-md rounded-xl bg-slate-50 p-4">
                <label className="label" htmlFor="cad-converter">{text(lang, 'Convertisseur CAD → FCFA', 'CAD → FCFA converter')}</label>
                <input id="cad-converter" className="input" type="number" min="0" inputMode="decimal" value={cadAmount} onChange={(event) => setCadAmount(event.target.value)} />
                <p className="mt-2 text-sm font-semibold text-slate-700" aria-live="polite">{cadAmount === '' ? text(lang, `Taux : 1 CAD = ${CAD_TO_XAF} FCFA`, `Rate: 1 CAD = ${CAD_TO_XAF} FCFA`) : formatXaf(cadToXaf(cadAmount))}</p>
              </div>
            )}
            {destination === 'diplomes-camerounais' ? (
              <div className="mt-4">
                <input
                  className="input"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={text(lang, 'Rechercher votre établissement : Douala, ENS, BTS…', 'Search your institution: Douala, ENS, BTS…')}
                  aria-label={text(lang, 'Rechercher un établissement', 'Search an institution')}
                />
                {TARIFF_SECTIONS.map((slug) => {
                  const group = filteredTariffs.filter((service) => service.section?.slug === slug)
                  if (group.length === 0) return null
                  return (
                    <div key={slug} className="mt-5">
                      <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                        {lang === 'en' ? group[0].section.name_en : group[0].section.name_fr}
                      </h3>
                      <div className="mt-2 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                        {group.map((service) => <ServiceCard key={service.id} service={service} />)}
                      </div>
                    </div>
                  )
                })}
                {filteredTariffs.length === 0 && tariffs.length > 0 && (
                  <p className="mt-4 text-sm text-slate-500">
                    {text(lang, 'Aucun établissement trouvé. Contactez-nous : nous traitons aussi les cas non listés.', 'No institution found. Contact us: we also handle unlisted cases.')}
                  </p>
                )}
              </div>
            ) : loading ? (
              <PageLoader />
            ) : guideServices.length > 0 ? (
              <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {guideServices.map((service) => <ServiceCard key={service.id} service={service} />)}
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-500">{text(lang, 'Bientôt en ligne. Contactez-nous.', 'Coming soon. Contact us.')}</p>
            )}
          </div>
        </section>

        {preparation.length > 0 && (
          <section className="mt-10">
            <h2 className="text-xl font-bold text-slate-900">{text(lang, 'Préparer vos pièces', 'Prepare your documents')}</h2>
            <p className="mt-1 text-sm text-slate-500">{text(lang, 'Pièces authentiques, légalisées et traduites : évitez les refus.', 'Authentic, legalised, translated documents: avoid refusals.')}</p>
            <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {preparation.map((service) => <ServiceCard key={service.id} service={service} />)}
            </div>
          </section>
        )}

        <Link
          to={consultation ? '/service/equivalence-consultation' : '/contact'}
          className="mt-10 flex items-center justify-between gap-4 rounded-2xl border border-oasis-sage bg-oasis-green-light/60 px-5 py-4 text-inherit no-underline transition hover:border-oasis-blue"
        >
          <span>
            <span className="block font-bold text-slate-900">{text(lang, 'Pas sûr de la démarche ?', 'Not sure which process?')}</span>
            <span className="text-sm text-slate-500">{text(lang, 'Conseil personnalisé en 30 min.', 'Personal advice in 30 min.')}</span>
          </span>
          <span className="btn-primary shrink-0 !py-2 text-sm">{text(lang, 'Être conseillé', 'Get advice')}</span>
        </Link>

        <p className="mt-6 text-center text-xs text-slate-400">
          {text(lang, 'La décision d’équivalence appartient à l’organisme officiel. Ses frais sont réglés directement auprès de lui.', 'The equivalence decision belongs to the official body. Its fees are paid directly to it.')}
        </p>
      </div>
    </div>
  )
}
