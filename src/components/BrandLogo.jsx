import { Link } from 'react-router-dom'

// header: horizontal colour lockup (icon + name) for light backgrounds.
// footer: stacked white logo with tagline for the dark green footer.
const VARIANTS = {
  header: {
    src: '/logo-horizontal.png',
    width: 710,
    height: 192,
    className: 'h-10 w-auto sm:h-11 md:h-12'
  },
  footer: {
    src: '/logo-white.png',
    width: 720,
    height: 534,
    className: 'h-auto w-44 sm:w-52'
  }
}

export default function BrandLogo({ variant = 'header' }) {
  const logo = VARIANTS[variant] || VARIANTS.header
  return (
    <Link to="/" className="group inline-flex w-fit shrink-0 items-center" aria-label="Oasis-Doc — Accueil / Home">
      <img
        src={logo.src}
        alt="Oasis-Doc"
        width={logo.width}
        height={logo.height}
        decoding="async"
        className={`${logo.className} max-w-full object-contain transition-opacity duration-200 group-hover:opacity-90`}
      />
    </Link>
  )
}
