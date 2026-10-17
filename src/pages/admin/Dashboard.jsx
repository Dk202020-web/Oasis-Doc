import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../supabaseClient'
import { useLang, pick, text } from '../../context/LangContext'
import StatusBadges from '../../components/StatusBadges'
import { formatXaf } from '../../lib/pricing'
import { ageLabel } from '../../lib/time'

const EMPTY = { pending: 0, paid: 0, in_progress: 0, final: 0, rejected: 0, needs_quote: 0, express_open: 0, month_requests: 0, month_revenue_xaf: 0 }
const SELECT = 'id, status, payment_status, work_status, created_at, updated_at, price_at_order, needs_quote, is_express, quantity, service:services(name_fr, name_en), order:orders(order_ref, user:users(full_name))'


function TaskList({ title, hint, items, empty, lang, tone = 'slate' }) {
  const tones = { slate: 'text-slate-900', amber: 'text-amber-700', emerald: 'text-emerald-700' }
  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 className={`text-sm font-bold ${tones[tone]}`}>{title}</h2>
        {hint && <p className="text-xs text-slate-500">{hint}</p>}
      </header>
      <ul className="divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.id}>
            <Link to={`/admin/requests/${item.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-inherit no-underline hover:bg-slate-50">
              <span className="min-w-0">
                <span className="block truncate font-medium text-slate-800">{pick(item.service, 'name', lang)}</span>
                <span className="block truncate text-xs text-slate-500">
                  {item.order?.user?.full_name || '—'} · <span className="font-mono">{item.order?.order_ref}</span> · {ageLabel(item.created_at, lang)}
                </span>
              </span>
              {item.is_express && <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700 ring-1 ring-emerald-200">Express</span>}
            </Link>
          </li>
        ))}
        {items.length === 0 && <li className="px-4 py-5 text-center text-sm text-slate-400">{empty}</li>}
      </ul>
    </section>
  )
}

export default function Dashboard() {
  const { lang } = useLang()
  const [counts, setCounts] = useState(EMPTY)
  const [lists, setLists] = useState({ quotes: [], paid: [], express: [], recent: [] })
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      const [countsResult, quotes, paid, express, recent] = await Promise.all([
        supabase.rpc('admin_request_counts'),
        supabase.from('order_items').select(SELECT).eq('needs_quote', true).neq('status', 'rejected').order('created_at').limit(6),
        supabase.from('order_items').select(SELECT).eq('status', 'paid').order('created_at').limit(6),
        supabase.from('order_items').select(SELECT).eq('is_express', true).in('status', ['paid', 'in_progress']).order('created_at').limit(6),
        supabase.from('order_items').select(SELECT).order('created_at', { ascending: false }).limit(8)
      ])
      if (!active) return
      if (countsResult.error) {
        console.error(countsResult.error)
        setLoadError(true)
      } else {
        setCounts({ ...EMPTY, ...countsResult.data })
      }
      setLists({ quotes: quotes.data || [], paid: paid.data || [], express: express.data || [], recent: recent.data || [] })
    }
    load()
    return () => { active = false }
  }, [])

  const kpis = [
    { label: text(lang, 'À traiter (payé)', 'To process (paid)'), value: counts.paid, to: '/admin/requests?status=paid', accent: 'text-oasis-green' },
    { label: text(lang, 'Devis à établir', 'Quotes to prepare'), value: counts.needs_quote, to: '/admin/requests?filter=quote', accent: 'text-amber-600' },
    { label: text(lang, 'En cours', 'In progress'), value: counts.in_progress, to: '/admin/requests?status=in_progress', accent: 'text-sky-700' },
    { label: text(lang, 'En attente de paiement', 'Awaiting payment'), value: counts.pending, to: '/admin/requests?status=pending', accent: 'text-slate-600' }
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{text(lang, 'Tableau de bord', 'Dashboard')}</h1>
          <p className="text-sm text-slate-500">{new Date().toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <Link to="/admin/requests" className="btn-outline !py-2 text-sm">{text(lang, 'Toutes les demandes', 'All requests')}</Link>
      </div>

      {loadError && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">
          {text(lang, 'Compteurs indisponibles : vérifiez que les migrations 0009 et 0010 sont appliquées.', 'Counters unavailable: check that migrations 0009 and 0010 are applied.')}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <Link key={kpi.label} to={kpi.to} className="rounded-2xl border border-slate-200 bg-white p-4 text-inherit no-underline transition hover:border-oasis-blue/40 hover:shadow-md">
            <div className={`text-3xl font-bold ${kpi.accent}`}>{kpi.value}</div>
            <div className="mt-1 text-sm text-slate-500">{kpi.label}</div>
          </Link>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-gradient-to-br from-[#1F4A37] to-[#102E22] p-4 text-white">
          <div className="text-xs font-semibold uppercase tracking-wide text-white/70">{text(lang, 'Chiffre du mois (payé)', 'Month revenue (paid)')}</div>
          <div className="mt-1 text-2xl font-bold">{formatXaf(counts.month_revenue_xaf)}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{text(lang, 'Demandes ce mois', 'Requests this month')}</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{counts.month_requests}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{text(lang, 'Finalisées / rejetées', 'Completed / rejected')}</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{counts.final} <span className="text-base font-semibold text-rose-600">/ {counts.rejected}</span></div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <TaskList
          lang={lang}
          tone="amber"
          title={text(lang, 'Devis à établir', 'Quotes to prepare')}
          hint={text(lang, 'Le client attend un prix avant de payer.', 'The customer is waiting for a price before paying.')}
          items={lists.quotes}
          empty={text(lang, 'Aucun devis en attente.', 'No pending quotes.')}
        />
        <TaskList
          lang={lang}
          tone="emerald"
          title={text(lang, 'Payé — à démarrer', 'Paid — to start')}
          hint={text(lang, 'Les plus anciennes d’abord.', 'Oldest first.')}
          items={lists.paid}
          empty={text(lang, 'Rien à démarrer.', 'Nothing to start.')}
        />
        <TaskList
          lang={lang}
          title={text(lang, 'Express en cours', 'Open express requests')}
          hint={text(lang, 'Délai réduit promis au client.', 'Shorter timeline promised to the customer.')}
          items={lists.express}
          empty={text(lang, 'Aucune demande express.', 'No express requests.')}
        />
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white">
        <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-bold">{text(lang, 'Dernières demandes', 'Latest requests')}</h2>
          <Link to="/admin/requests" className="text-xs font-semibold">{text(lang, 'Tout voir →', 'See all →')}</Link>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <tbody>
              {lists.recent.map((item) => (
                <tr key={item.id} className="border-t border-slate-100 first:border-t-0 hover:bg-slate-50/60">
                  <td className="px-4 py-2.5">
                    <Link to={`/admin/requests/${item.id}`} className="font-medium text-slate-800 no-underline hover:text-oasis-blue">{pick(item.service, 'name', lang)}</Link>
                    <div className="text-xs text-slate-500">{item.order?.user?.full_name || '—'}</div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">{item.order?.order_ref}</td>
                  <td className="px-4 py-2.5 text-right font-semibold">{item.needs_quote ? text(lang, 'Devis', 'Quote') : formatXaf(item.price_at_order)}</td>
                  <td className="px-4 py-2.5"><StatusBadges item={item} /></td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{ageLabel(item.created_at, lang)}</td>
                </tr>
              ))}
              {lists.recent.length === 0 && (
                <tr><td className="px-4 py-6 text-center text-slate-400">{text(lang, 'Aucune demande pour le moment.', 'No requests yet.')}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
