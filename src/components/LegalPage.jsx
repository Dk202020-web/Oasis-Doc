import { Link } from 'react-router-dom'
import { useLang, text } from '../context/LangContext'

// Shared layout for the Privacy and Terms pages.
// sections: [{ fr: { title, body: [paragraphs] }, en: { title, body: [paragraphs] } }]
export default function LegalPage({ titleFr, titleEn, updated, introFr, introEn, sections }) {
  const { lang } = useLang()

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
      <h1 className="text-3xl font-bold text-oasis-charcoal">{text(lang, titleFr, titleEn)}</h1>
      <p className="mt-2 text-sm text-slate-500">
        {text(lang, `Dernière mise à jour : ${updated.fr}`, `Last updated: ${updated.en}`)}
      </p>
      <p className="mt-6 leading-7 text-slate-700">{text(lang, introFr, introEn)}</p>

      <div className="mt-8 space-y-8">
        {sections.map((section, index) => {
          const content = lang === 'en' ? section.en : section.fr
          return (
            <section key={content.title}>
              <h2 className="text-xl font-bold text-oasis-charcoal">
                {index + 1}. {content.title}
              </h2>
              <div className="mt-3 space-y-3">
                {content.body.map((paragraph) => (
                  <p key={paragraph} className="leading-7 text-slate-700">{paragraph}</p>
                ))}
              </div>
            </section>
          )
        })}
      </div>

      <div className="mt-10 rounded-2xl bg-white p-5 ring-1 ring-slate-200/80">
        <p className="text-slate-700">
          {text(lang, 'Une question sur ce texte ?', 'A question about this page?')}{' '}
          <Link to="/contact" className="font-semibold text-oasis-green-dark">
            {text(lang, 'Contactez-nous', 'Contact us')}
          </Link>
        </p>
      </div>
    </div>
  )
}
