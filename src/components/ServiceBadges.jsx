import { useLang, text } from '../context/LangContext'

const styles = {
  quote: 'bg-amber-50 text-amber-800 ring-amber-200',
  original: 'bg-sky-50 text-sky-800 ring-sky-200',
  presence: 'bg-violet-50 text-violet-800 ring-violet-200',
  express: 'bg-emerald-50 text-emerald-800 ring-emerald-200'
}

// Practical constraints a customer must know before ordering. Lists pass
// `max` to keep cards light; the service page shows them all.
export default function ServiceBadges({ service, className = '', max = Infinity }) {
  const { lang } = useLang()
  const badges = []
  if (service.pricing_mode === 'quote') badges.push(['quote', text(lang, 'Sur devis', 'On quote')])
  if (service.requires_presence) badges.push(['presence', text(lang, 'Présence requise', 'In person')])
  if (service.requires_original) badges.push(['original', text(lang, 'Original requis', 'Original needed')])
  if (service.express_available) badges.push(['express', text(lang, 'Express', 'Express')])
  if (badges.length === 0) return null

  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {badges.slice(0, max).map(([key, label]) => (
        <span key={key} className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${styles[key]}`}>
          {label}
        </span>
      ))}
    </div>
  )
}
