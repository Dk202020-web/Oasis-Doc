import { Link } from 'react-router-dom'
import { useLang, pick, text } from '../context/LangContext'
import ServiceBadges from './ServiceBadges'
import { processingLabel, serviceUrl, startingPriceLabel } from '../lib/pricing'

function ArrowIcon() {
  return <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3.5 10h12M11 4.5 16.5 10 11 15.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

// One catalogue entry, reduced to what decides a click: name, price,
// timeline and at most two constraints. Details live on the service page.
export default function ServiceCard({ service, showSection = false }) {
  const { lang } = useLang()
  return (
    <Link
      to={serviceUrl(service)}
      className="group flex h-full flex-col rounded-2xl border border-slate-200/80 bg-white p-4 text-inherit no-underline shadow-sm transition hover:-translate-y-0.5 hover:border-oasis-green/40 hover:shadow-lg"
    >
      {showSection && service.section && (
        <span className="mb-1 text-[11px] font-bold uppercase tracking-[.12em] text-oasis-green-dark">{pick(service.section, 'name', lang)}</span>
      )}
      <span className="flex items-start justify-between gap-3">
        <span className="font-semibold leading-6 text-slate-900 group-hover:text-oasis-blue">{pick(service, 'name', lang)}</span>
        <span className="mt-1 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-oasis-blue"><ArrowIcon /></span>
      </span>
      <ServiceBadges service={service} max={2} className="mt-2" />
      <span className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-3">
        <span className="text-sm font-extrabold text-oasis-blue">
          {service.pricing_mode !== 'quote' && <span className="mr-1 text-xs font-semibold text-slate-500">{text(lang, 'dès', 'from')}</span>}
          {startingPriceLabel(service, lang)}
        </span>
        <span className="text-xs text-slate-500">⏱ {processingLabel(service, lang)}</span>
      </span>
    </Link>
  )
}
