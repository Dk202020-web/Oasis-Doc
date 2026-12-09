import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useLang } from '../context/LangContext'

// Public address of the site. Change it in .env (VITE_SITE_URL) if the
// domain ever changes; sitemap.xml, robots.txt and index.html use the same.
const SITE_URL = (import.meta.env.VITE_SITE_URL || 'https://oasis-doc.com').replace(/\/$/, '')

const BRAND = 'Oasis-Doc'

const DEFAULT_META = {
  fr: {
    title: 'Services de documents officiels',
    description: 'Équivalence de diplômes, légalisation, obtention d’actes et traduction certifiée. Commandez en ligne et suivez votre dossier jusqu’au résultat.'
  },
  en: {
    title: 'Official document services',
    description: 'Diploma equivalence, legalisation, certificate retrieval and certified translation. Order online and follow your file until the result.'
  }
}

// One entry per public page. Pages not listed here keep the default text.
const PAGES = {
  '/': DEFAULT_META,
  '/services': {
    fr: { title: 'Tous nos services', description: 'Légalisation, actes d’état civil, documents judiciaires, identité et voyage, traduction officielle et équivalence de diplômes : prix affichés et commande en ligne.' },
    en: { title: 'All our services', description: 'Legalisation, civil status records, court documents, identity and travel, official translation and diploma equivalence: clear prices and online ordering.' }
  },
  '/equivalence-diplome': {
    fr: { title: 'Équivalence de diplômes', description: 'Faites reconnaître vos diplômes camerounais au Canada, au Québec, en France, en Europe ou aux États-Unis. Nous préparons et suivons votre dossier.' },
    en: { title: 'Diploma equivalence', description: 'Get your Cameroonian diplomas recognised in Canada, Québec, France, Europe or the USA. We prepare and follow your file.' }
  },
  '/comment-ca-marche': {
    fr: { title: 'Comment ça marche', description: 'Choisissez votre service, envoyez vos documents, payez et suivez votre dossier en ligne jusqu’à la livraison.' },
    en: { title: 'How it works', description: 'Choose your service, send your documents, pay and follow your file online until delivery.' }
  },
  '/faq': {
    fr: { title: 'Questions fréquentes', description: 'Délais, paiement, documents à fournir, livraison et suivi : les réponses à vos questions sur Oasis-Doc.' },
    en: { title: 'Frequently asked questions', description: 'Timelines, payment, required documents, delivery and tracking: answers to your questions about Oasis-Doc.' }
  },
  '/contact': {
    fr: { title: 'Nous contacter', description: 'Écrivez-nous sur WhatsApp pour une question ou un accompagnement avant votre commande.' },
    en: { title: 'Contact us', description: 'Write to us on WhatsApp for a question or for help before your order.' }
  },
  '/suivi': {
    fr: { title: 'Suivi de commande', description: 'Suivez l’état de votre commande Oasis-Doc avec votre référence.' },
    en: { title: 'Order tracking', description: 'Track your Oasis-Doc order with your reference.' }
  },
  '/confidentialite': {
    fr: { title: 'Politique de confidentialité', description: 'Comment Oasis-Doc collecte, utilise et protège vos données et vos documents.' },
    en: { title: 'Privacy policy', description: 'How Oasis-Doc collects, uses and protects your data and documents.' }
  },
  '/conditions': {
    fr: { title: 'Conditions générales', description: 'Les conditions de commande, de paiement, de traitement et de livraison des services Oasis-Doc.' },
    en: { title: 'Terms and conditions', description: 'Ordering, payment, processing and delivery terms for Oasis-Doc services.' }
  },
  '/connexion': {
    fr: { title: 'Connexion', description: DEFAULT_META.fr.description },
    en: { title: 'Sign in', description: DEFAULT_META.en.description }
  },
  '/inscription': {
    fr: { title: 'Créer un compte', description: DEFAULT_META.fr.description },
    en: { title: 'Create an account', description: DEFAULT_META.en.description }
  },
  '/panier': {
    fr: { title: 'Mon panier', description: DEFAULT_META.fr.description },
    en: { title: 'My cart', description: DEFAULT_META.en.description }
  }
}

// Personal and admin pages must never show up in search results.
const PRIVATE_PREFIXES = ['/admin', '/panier', '/confirmation', '/mes-commandes', '/mon-compte', '/mes-equivalences', '/reinitialiser-mot-de-passe', '/mot-de-passe-oublie']

function setMeta(attribute, key, content) {
  let tag = document.head.querySelector(`meta[${attribute}="${key}"]`)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attribute, key)
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', content)
}

function setCanonical(href) {
  let link = document.head.querySelector('link[rel="canonical"]')
  if (!link) {
    link = document.createElement('link')
    link.setAttribute('rel', 'canonical')
    document.head.appendChild(link)
  }
  link.setAttribute('href', href)
}

export default function PageMeta() {
  const { pathname } = useLocation()
  const { lang } = useLang()

  useEffect(() => {
    const page = PAGES[pathname] || DEFAULT_META
    const meta = page[lang] || page.fr
    const title = pathname === '/' ? `${BRAND} | ${meta.title}` : `${meta.title} | ${BRAND}`
    const url = `${SITE_URL}${pathname === '/' ? '/' : pathname}`
    const isPrivate = PRIVATE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))

    document.documentElement.lang = lang
    document.title = title
    setMeta('name', 'description', meta.description)
    setMeta('name', 'robots', isPrivate ? 'noindex, nofollow' : 'index, follow')
    setMeta('property', 'og:title', title)
    setMeta('property', 'og:description', meta.description)
    setMeta('property', 'og:url', url)
    setMeta('property', 'og:locale', lang === 'en' ? 'en_US' : 'fr_FR')
    setMeta('name', 'twitter:title', title)
    setMeta('name', 'twitter:description', meta.description)
    setCanonical(url)
  }, [pathname, lang])

  return null
}
