import { Link } from 'react-router-dom'
import { useLang, pick, text } from '../context/LangContext'
import ServiceBadges from './ServiceBadges'
import { processingLabel, serviceUrl, startingPriceLabel } from '../lib/pricing'
import { firstSentence } from '../lib/text'

function ArrowIcon() {
  return <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3.5 10h12M11 4.5 16.5 10 11 15.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

// Compact service preview: key included work, price, timeline and constraints.
export default function ServiceCard({ service, showSection = false }) {
  const { lang } = useLang()
  const included = lang === 'en' ? service.included_en || service.included_fr : service.included_fr || service.included_en
  const features = Array.isArray(included) ? included.filter(Boolean).slice(0, 2) : []
  const summary = firstSentence(pick(service, 'description', lang), 92)
  return (
    <Link
      to={serviceUrl(service)}
      className="group flex h-full flex-col rounded-2xl border border-slate-200/80 bg-white p-5 text-inherit no-underline shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-oasis-green/50 hover:shadow-lg focus-visible:outline-2 focus-visible:outline-oasis-green focus-visible:outline-offset-2 motion-reduce:transform-none"
    >
      {showSection && service.section && (
        <span className="mb-1 text-[11px] font-bold uppercase tracking-[.12em] text-oasis-green-dark">{pick(service.section, 'name', lang)}</span>
      )}
      <span className="flex items-start justify-between gap-3">
        <span className="line-clamp-2 font-bold leading-6 text-slate-900 group-hover:text-oasis-blue">{pick(service, 'name', lang)}</span>
        <span className="mt-1 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-oasis-blue"><ArrowIcon /></span>
      </span>
      <ServiceBadges service={service} max={2} className="mt-2" />
      {features.length > 0 ? (
        <div className="mt-3">
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{text(lang, 'Inclus', 'Included')}</p>
          <ul className="space-y-1.5">
            {features.map((feature) => (
              <li key={feature} className="flex min-w-0 items-start gap-2 text-xs leading-5 text-slate-600">
                <svg className="mt-1 h-3.5 w-3.5 shrink-0 text-oasis-green" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="m3.5 8.2 3 3 6-6.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="line-clamp-1">{feature}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : summary ? (
        <p className="mt-3 line-clamp-2 min-h-10 text-xs leading-5 text-slate-600">{summary}</p>
      ) : null}
      <span className="mt-auto flex flex-wrap items-end justify-between gap-2 border-t border-slate-100 pt-3">
        <span className="text-base font-extrabold text-oasis-blue">
          {service.pricing_mode !== 'quote' && <span className="mr-1 text-xs font-semibold text-slate-500">{text(lang, 'dès', 'from')}</span>}
          {startingPriceLabel(service, lang)}
        </span>
        <span className="text-xs text-slate-500">⏱ {processingLabel(service, lang)}</span>
      </span>
    </Link>
  )
}
