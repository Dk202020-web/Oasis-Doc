import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { supabase } from '../supabaseClient'
import { useLang, text } from '../context/LangContext'
import ServiceCard from '../components/ServiceCard'
import PageLoader from '../components/PageLoader'
import { EQUIVALENCE_DESTINATIONS } from '../components/EquivalenceSpotlight'

// Guided entry point for diploma recognition. It explains how the process
// really works from Cameroon and routes each destination to the matching
// catalogue services (ordered, priced and tracked like every other service).
const GUIDES = {
  canada: {
    services: ['eca-wes-canada', 'eca-autres-organismes', 'reconnaissance-professionnelle-canada'],
    fr: 'Pour l’immigration (Entrée express, PCP), IRCC exige une évaluation des diplômes d’études (EDE/ECA) par un organisme désigné : WES, ICAS, IQAS, CES ou ICES. Les relevés doivent généralement être envoyés directement par votre établissement, sous pli scellé. Pour exercer une profession réglementée (médecin, pharmacien, ingénieur…), l’ordre professionnel a sa propre procédure.',
    en: 'For immigration (Express Entry, PNP), IRCC requires an Educational Credential Assessment (ECA) by a designated body: WES, ICAS, IQAS, CES or ICES. Transcripts usually must be sent directly by your institution in a sealed envelope. To practise a regulated profession (physician, pharmacist, engineer…), the regulator has its own process.'
  },
  quebec: {
    services: ['evaluation-comparative-quebec'],
    fr: 'Le Québec délivre sa propre « Évaluation comparative des études effectuées hors du Québec » (MIFI), utilisée par les employeurs et certains programmes québécois. Elle ne remplace pas l’EDE fédérale pour Entrée express.',
    en: 'Québec issues its own “Comparative evaluation for studies done outside Québec” (MIFI), used by employers and some Québec programmes. It does not replace the federal ECA for Express Entry.'
  },
  france: {
    services: ['enic-naric-france', 'campus-france-etudes'],
    fr: 'L’attestation de comparabilité ENIC-NARIC (France Éducation international) situe votre diplôme dans le système français pour l’emploi ou les concours ; elle n’est pas obligatoire mais très demandée. Pour étudier en France, la procédure passe par Campus France Cameroun (« Études en France »).',
    en: 'The ENIC-NARIC comparability statement (France Éducation international) places your diploma within the French system for jobs or competitive exams; optional but often requested. To study in France, the procedure goes through Campus France Cameroon (“Études en France”).'
  },
  belgique: {
    services: ['equivalence-belgique'],
    fr: 'En Belgique francophone, l’équivalence est délivrée par la Fédération Wallonie-Bruxelles ; elle est exigée pour certaines inscriptions et professions.',
    en: 'In French-speaking Belgium, equivalence is issued by the Wallonia-Brussels Federation; it is required for some enrolments and professions.'
  },
  allemagne: {
    services: ['zab-allemagne'],
    fr: 'Vérifiez d’abord votre établissement dans la base anabin. S’il n’y figure pas avec le bon statut, demandez un « Statement of Comparability » à la ZAB, souvent utile pour l’emploi et le visa de travail.',
    en: 'First check your institution in the anabin database. If it is not listed with the right status, apply to the ZAB for a Statement of Comparability, often useful for jobs and work visas.'
  },
  'royaume-uni': {
    services: ['uk-enic'],
    fr: 'UK ENIC délivre un « Statement of Comparability » qui compare votre diplôme au système britannique (emploi, études, certains visas).',
    en: 'UK ENIC issues a Statement of Comparability comparing your diploma with the UK system (jobs, studies, some visas).'
  },
  'etats-unis': {
    services: ['evaluation-usa'],
    fr: 'Les universités et employeurs américains demandent une évaluation par un membre NACES (WES, ECE…), souvent « cours par cours » avec calcul de moyenne (GPA).',
    en: 'US universities and employers ask for an evaluation by a NACES member (WES, ECE…), often course-by-course with a GPA.'
  },
  cameroun: {
    services: ['equivalence-minesup'],
    fr: 'Pour utiliser au Cameroun un diplôme obtenu à l’étranger (fonction publique, concours, poursuite d’études), l’équivalence est délivrée par le MINESUP après authentification du diplôme et examen par la Commission nationale des équivalences.',
    en: 'To use a diploma obtained abroad in Cameroon (civil service, exams, further studies), equivalence is issued by MINESUP after the diploma is authenticated and reviewed by the National Equivalence Commission.'
  }
}

const STEPS = [
  {
    fr: ['Rassembler les pièces', 'Diplômes, relevés de toutes les années, acte de naissance et pièce d’identité. Duplicata si un diplôme est perdu ou non édité.'],
    en: ['Gather documents', 'Diplomas, transcripts for every year, birth certificate and ID. Duplicates if a diploma is lost or not yet printed.']
  },
  {
    fr: ['Authentifier et légaliser', 'Légalisation par l’autorité émettrice (université, Office du Bac, GCE Board), puis MINREX si le pays l’exige.'],
    en: ['Authenticate and legalise', 'Legalisation by the issuing authority (university, Office du Bac, GCE Board), then MINREX if the country requires it.']
  },
  {
    fr: ['Traduire si nécessaire', 'Traduction certifiée pour les documents qui ne sont pas dans la langue de l’organisme (ex. : GCE pour la France).'],
    en: ['Translate if needed', 'Certified translation for documents not in the body’s language (e.g. GCE for France).']
  },
  {
    fr: ['Déposer et suivre', 'Ouverture du dossier, envoi des relevés sous pli scellé, réponses aux demandes de l’organisme jusqu’au résultat.'],
    en: ['File and follow up', 'File opening, sealed transcripts, answers to the body’s requests until the result.']
  }
]

const PREPARATION = ['releves-officiels-pli-scelle', 'legalisation-diplome-superieur', 'legalisation-minrex', 'traduction-en-fr', 'duplicata-diplome', 'authentification-diplome']

export default function DiplomaEquivalence() {
  const { lang } = useLang()
  const { hash } = useLocation()
  const [services, setServices] = useState({})
  const [loading, setLoading] = useState(true)
  const [destination, setDestination] = useState(() => {
    const id = hash.replace('#', '')
    return GUIDES[id] ? id : 'canada'
  })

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

  const guide = GUIDES[destination]
  const guideServices = useMemo(() => guide.services.map((slug) => services[slug]).filter(Boolean), [guide, services])
  const preparation = useMemo(() => PREPARATION.map((slug) => services[slug]).filter(Boolean), [services])
  const consultation = services['equivalence-consultation']

  return (
    <div className="bg-oasis-bg pb-16">
      <section className="bg-gradient-to-br from-[#102E22] via-[#1F4A37] to-[#2E6A4B] text-white">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
          <p className="text-xs font-bold uppercase tracking-[.18em] text-white/70">{text(lang, 'Équivalence de diplômes', 'Diploma equivalence')}</p>
          <h1 className="mt-3 max-w-3xl text-3xl font-bold leading-tight sm:text-5xl">
            {text(lang, 'Vos diplômes camerounais, reconnus à l’étranger.', 'Your Cameroonian diplomas, recognised abroad.')}
          </h1>
          <p className="mt-4 max-w-2xl leading-7 text-white/85">
            {text(
              lang,
              'Chaque pays a son organisme et ses exigences. Choisissez votre destination : nous vous indiquons la bonne évaluation et préparons tout le dossier depuis le Cameroun.',
              'Each country has its own body and requirements. Choose your destination: we point you to the right evaluation and prepare the whole file from Cameroon.'
            )}
          </p>
          <p className="mt-4 max-w-2xl rounded-xl bg-white/10 p-3 text-xs leading-5 text-white/80 ring-1 ring-white/15">
            {text(
              lang,
              'Oasis-Doc est un service d’accompagnement : la décision d’équivalence appartient toujours à l’organisme officiel. Les frais de ces organismes sont réglés directement auprès d’eux.',
              'Oasis-Doc is an assistance service: the equivalence decision always belongs to the official body. Their fees are paid directly to them.'
            )}
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4">
        <section className="-mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => {
            const [title, body] = lang === 'en' ? step.en : step.fr
            return (
              <div key={title} className="rounded-2xl bg-white p-5 shadow-[0_12px_24px_-18px_rgba(16,46,34,.45)] ring-1 ring-slate-200/80">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-oasis-blue text-sm font-bold text-white">{index + 1}</span>
                <h2 className="mt-3 font-bold text-slate-900">{title}</h2>
                <p className="mt-1 text-sm leading-6 text-slate-600">{body}</p>
              </div>
            )
          })}
        </section>

        <section id="destinations" className="mt-12 scroll-mt-24">
          <h2 className="text-2xl font-bold text-slate-900">{text(lang, 'Où voulez-vous faire reconnaître votre diplôme ?', 'Where do you want your diploma recognised?')}</h2>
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

          <div className="mt-5 rounded-2xl bg-white p-5 ring-1 ring-slate-200/80 sm:p-6" role="tabpanel">
            <p className="max-w-3xl leading-7 text-slate-700">{lang === 'en' ? guide.en : guide.fr}</p>
            {loading ? (
              <PageLoader />
            ) : (
              <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {guideServices.map((service) => <ServiceCard key={service.id} service={service} />)}
              </div>
            )}
            {!loading && guideServices.length === 0 && (
              <p className="mt-4 text-sm text-slate-500">{text(lang, 'Ce parcours sera bientôt disponible en ligne. Contactez-nous pour un accompagnement.', 'This pathway will soon be available online. Contact us for assistance.')}</p>
            )}
          </div>
        </section>

        {preparation.length > 0 && (
          <section className="mt-12">
            <h2 className="text-2xl font-bold text-slate-900">{text(lang, 'Préparer les pièces au Cameroun', 'Prepare your documents in Cameroon')}</h2>
            <p className="mt-2 max-w-3xl text-slate-600">
              {text(lang, 'Les organismes rejettent souvent des dossiers pour des pièces non authentiques, non légalisées ou mal traduites. Commandez ces étapes en même temps que votre évaluation.', 'Bodies often reject files for documents that are not authentic, not legalised or badly translated. Order these steps together with your evaluation.')}
            </p>
            <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {preparation.map((service) => <ServiceCard key={service.id} service={service} showSection />)}
            </div>
          </section>
        )}

        <section className="mt-12 flex flex-col items-start gap-4 rounded-2xl border border-oasis-sage bg-oasis-green-light/60 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">{text(lang, 'Pas sûr de la démarche à suivre ?', 'Not sure which process to follow?')}</h2>
            <p className="mt-1 text-sm text-slate-600">{text(lang, 'Un conseiller étudie votre profil et votre projet en 30 minutes.', 'An adviser reviews your profile and plan in 30 minutes.')}</p>
          </div>
          <Link to={consultation ? '/service/equivalence-consultation' : '/contact'} className="btn-primary shrink-0">
            {text(lang, 'Réserver une consultation', 'Book a guidance session')}
          </Link>
        </section>
      </div>
    </div>
  )
}
