import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { supabase } from '../../supabaseClient'
import { useAuth } from '../../context/AuthContext'
import { useLang, text } from '../../context/LangContext'

function Icon({ name }) {
  const props = { className: 'h-[18px] w-[18px] shrink-0', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' }
  switch (name) {
    case 'dashboard': return <svg {...props}><rect x="3.5" y="3.5" width="7" height="8" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.5" /><rect x="3.5" y="14.5" width="7" height="6" rx="1.5" /></svg>
    case 'requests': return <svg {...props}><path d="M4 6.5h16M4 12h16M4 17.5h10" /></svg>
    case 'catalog': return <svg {...props}><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10l2 2h6.5A1.5 1.5 0 0 1 20 7.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5Z" /></svg>
    case 'delivery': return <svg {...props}><path d="M3.5 7h11v9h-11zM14.5 10h3.5l2.5 3v3h-6" /><circle cx="7" cy="17.5" r="1.5" /><circle cx="17" cy="17.5" r="1.5" /></svg>
    case 'admins': return <svg {...props}><circle cx="9" cy="8" r="3.5" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .8 3 2.8 3 5.5" /></svg>
    case 'settings': return <svg {...props}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1v.3a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.7-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7h-.3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1v-.3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7h.3a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z" /></svg>
    case 'archive': return <svg {...props}><rect x="3.5" y="4" width="17" height="4.5" rx="1" /><path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4" /></svg>
    default: return <svg {...props}><path d="M5 12h14M12 5l7 7-7 7" /></svg>
  }
}

const linkClass = ({ isActive }) =>
  `flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium no-underline transition ${
    isActive ? 'bg-oasis-blue text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`

function Badge({ value, tone = 'amber' }) {
  if (!value) return null
  const tones = { amber: 'bg-amber-500 text-white', rose: 'bg-rose-500 text-white' }
  return <span className={`ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${tones[tone]}`}>{value}</span>
}

export default function AdminLayout() {
  const { lang } = useLang()
  const { profile, user } = useAuth()
  const { pathname } = useLocation()
  const [counts, setCounts] = useState(null)

  // Refresh the sidebar counters whenever the admin navigates, so badges
  // reflect work done on the previous page.
  useEffect(() => {
    let active = true
    supabase.rpc('admin_request_counts').then(({ data }) => {
      if (active && data) setCounts(data)
    })
    return () => { active = false }
  }, [pathname])

  const toProcess = (counts?.paid || 0) + (counts?.needs_quote || 0)

  const groups = [
    {
      label: text(lang, 'Opérations', 'Operations'),
      links: [
        { to: '/admin', end: true, icon: 'dashboard', label: text(lang, 'Tableau de bord', 'Dashboard') },
        { to: '/admin/requests', icon: 'requests', label: text(lang, 'Demandes', 'Requests'), badge: toProcess }
      ]
    },
    {
      label: text(lang, 'Catalogue', 'Catalogue'),
      links: [
        { to: '/admin/catalog', icon: 'catalog', label: text(lang, 'Services & tarifs', 'Services & pricing') },
        { to: '/admin/settings', icon: 'delivery', label: text(lang, 'Livraison & contacts', 'Delivery & contacts') }
      ]
    },
    {
      label: text(lang, 'Administration', 'Administration'),
      links: [
        { to: '/admin/admins', icon: 'admins', label: text(lang, 'Co-admins', 'Co-admins') },
        ...(counts?.diploma_quotes > 0
          ? [{ to: '/admin/equivalences', icon: 'archive', label: text(lang, 'Anciens devis équivalence', 'Legacy equivalence quotes') }]
          : [])
      ]
    }
  ]

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:py-8 lg:flex-row lg:gap-8">
      <aside className="lg:w-56 lg:shrink-0">
        <div className="mb-3 hidden rounded-xl border border-slate-200 bg-white p-3 lg:block">
          <p className="text-[11px] font-bold uppercase tracking-[.14em] text-slate-400">{text(lang, 'Administration', 'Administration')}</p>
          <p className="mt-1 truncate text-sm font-semibold text-slate-800">{profile?.full_name || user?.email}</p>
        </div>
        <nav className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 lg:flex-col lg:gap-4 lg:overflow-visible lg:border-0 lg:bg-transparent lg:p-0" aria-label={text(lang, 'Navigation administration', 'Admin navigation')}>
          {groups.map((group) => (
            <div key={group.label} className="flex gap-1 lg:flex-col">
              <p className="hidden px-3 pb-1 text-[11px] font-bold uppercase tracking-[.14em] text-slate-400 lg:block">{group.label}</p>
              {group.links.map((link) => (
                <NavLink key={link.to} to={link.to} end={link.end} className={linkClass}>
                  <Icon name={link.icon} />
                  <span>{link.label}</span>
                  <Badge value={link.badge} />
                </NavLink>
              ))}
            </div>
          ))}
          <Link to="/services" className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-oasis-blue no-underline hover:bg-oasis-blue-light lg:mt-2">
            <Icon name="external" />
            {text(lang, 'Voir le site', 'View site')}
          </Link>
        </nav>
      </aside>
      <div className="min-w-0 flex-1">
        <Outlet />
      </div>
    </div>
  )
}
