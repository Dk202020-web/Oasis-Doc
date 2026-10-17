import { text } from '../context/LangContext'

// "il y a 3 j" / "3 d ago" — how long a request has been waiting.
export function ageLabel(date, lang) {
  const hours = Math.max(0, (Date.now() - new Date(date).getTime()) / 36e5)
  if (hours < 1) return text(lang, 'à l’instant', 'just now')
  if (hours < 24) return text(lang, `il y a ${Math.floor(hours)} h`, `${Math.floor(hours)} h ago`)
  const days = Math.floor(hours / 24)
  return text(lang, `il y a ${days} j`, `${days} d ago`)
}
