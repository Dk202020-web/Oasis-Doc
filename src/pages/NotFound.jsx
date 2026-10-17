import { Link } from 'react-router-dom'
import { useLang, text } from '../context/LangContext'

export default function NotFound() {
  const { lang } = useLang()
  return (
    <div className="mx-auto max-w-lg px-4 py-16 text-center">
      <div className="card">
        <div className="font-mono text-5xl font-bold text-oasis-blue">404</div>
        <h1 className="mt-3 text-xl font-bold">{text(lang, 'Page introuvable', 'Page not found')}</h1>
        <p className="mt-2 text-sm text-slate-600">
          {text(lang, 'Le lien est peut-être incorrect ou la page a été déplacée.', 'The link may be wrong or the page may have moved.')}
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Link to="/" className="btn-primary">{text(lang, 'Retour à l’accueil', 'Back to home')}</Link>
          <Link to="/services" className="btn-outline">{text(lang, 'Voir les services', 'Browse services')}</Link>
        </div>
      </div>
    </div>
  )
}
