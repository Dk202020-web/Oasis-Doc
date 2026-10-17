import { useLang, text } from '../context/LangContext'

export function Spinner({ className = 'h-5 w-5' }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export default function PageLoader({ label }) {
  const { lang } = useLang()
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-3 p-8 text-slate-500" role="status">
      <Spinner className="h-6 w-6 text-oasis-blue" />
      <span>{label || text(lang, 'Chargement…', 'Loading…')}</span>
    </div>
  )
}
