import { Link } from 'react-router-dom'
import { useLang, text } from '../context/LangContext'

export const EQUIVALENCE_DESTINATIONS = [
  { id: 'canada', flag: '🇨🇦', fr: 'Canada', en: 'Canada' },
  { id: 'quebec', flag: '⚜️', fr: 'Québec', en: 'Québec' },
  { id: 'france', flag: '🇫🇷', fr: 'France', en: 'France' },
  { id: 'belgique', flag: '🇧🇪', fr: 'Belgique', en: 'Belgium' },
  { id: 'allemagne', flag: '🇩🇪', fr: 'Allemagne', en: 'Germany' },
  { id: 'royaume-uni', flag: '🇬🇧', fr: 'Royaume-Uni', en: 'United Kingdom' },
  { id: 'etats-unis', flag: '🇺🇸', fr: 'États-Unis', en: 'United States' },
  { id: 'cameroun', flag: '🇨🇲', fr: 'Diplôme étranger au Cameroun', en: 'Foreign diploma in Cameroon' }
]

// Highlights the diploma equivalence offer wherever it is placed.
// compact: a single banner line (services page); default: full block (home).
export default function EquivalenceSpotlight({ compact = false }) {
  const { lang } = useLang()

  if (compact) {
    return (
      <Link
        to="/equivalence-diplome"
        className="group flex flex-col gap-3 rounded-2xl bg-gradient-to-r from-[#102E22] via-[#1F4A37] to-[#2E6A4B] p-5 text-white no-underline shadow-lg sm:flex-row sm:items-center sm:justify-between sm:p-6"
      >
        <span className="flex items-center gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-2xl" aria-hidden="true">🎓</span>
          <span>
            <span className="block text-xs font-bold uppercase tracking-[.16em] text-white/70">{text(lang, 'Nouveau', 'New')}</span>
            <span className="block text-lg font-extrabold">{text(lang, 'Équivalence de diplômes', 'Diploma equivalence')}</span>
            <span className="block text-sm text-white/85">{text(lang, 'Canada, Québec, France, Europe, États-Unis : faites reconnaître vos diplômes camerounais.', 'Canada, Québec, France, Europe, USA: get your Cameroonian diplomas recognised.')}</span>
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center justify-center rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-oasis-green-dark transition group-hover:bg-oasis-green-light">
          {text(lang, 'Trouver mon évaluation →', 'Find my evaluation →')}
        </span>
      </Link>
    )
  }

  return (
    <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#102E22] via-[#1F4A37] to-[#2E6A4B] text-white shadow-[0_30px_60px_-35px_rgba(16,46,34,.8)]">
      <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[1.1fr_.9fr] lg:items-center">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-[.16em]">
            🎓 {text(lang, 'Études & carrière à l’étranger', 'Study & work abroad')}
          </p>
          <h2 className="mt-4 text-3xl font-bold leading-tight sm:text-4xl">
            {text(lang, 'Faites reconnaître vos diplômes partout dans le monde', 'Get your diplomas recognised anywhere in the world')}
          </h2>
          <p className="mt-4 max-w-xl leading-7 text-white/85">
            {text(
              lang,
              'WES et EDE pour le Canada, évaluation comparative du Québec, ENIC-NARIC France, ZAB, UK ENIC… Nous préparons votre dossier de A à Z : relevés officiels, légalisations, traductions et suivi.',
              'WES and ECA for Canada, Québec comparative evaluation, ENIC-NARIC France, ZAB, UK ENIC… We prepare your file from A to Z: official transcripts, legalisations, translations and follow-up.'
            )}
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Link to="/equivalence-diplome" className="inline-flex items-center justify-center rounded-xl bg-white px-5 py-3 text-sm font-bold text-oasis-green-dark no-underline transition hover:bg-oasis-green-light">
              {text(lang, 'Quelle évaluation pour mon projet ?', 'Which evaluation for my plan?')}
            </Link>
            <Link to="/service/equivalence-consultation" className="inline-flex items-center justify-center rounded-xl border border-white/40 px-5 py-3 text-sm font-bold text-white no-underline transition hover:bg-white/10">
              {text(lang, 'Réserver une consultation', 'Book a guidance session')}
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {EQUIVALENCE_DESTINATIONS.map((destination) => (
            <Link
              key={destination.id}
              to={`/equivalence-diplome#${destination.id}`}
              className={`flex items-center gap-2.5 rounded-xl bg-white/10 px-3 py-3 text-sm font-semibold text-white no-underline ring-1 ring-white/15 transition hover:bg-white/20 ${destination.id === 'cameroun' ? 'col-span-2' : ''}`}
            >
              <span className="text-xl" aria-hidden="true">{destination.flag}</span>
              {lang === 'en' ? destination.en : destination.fr}
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
