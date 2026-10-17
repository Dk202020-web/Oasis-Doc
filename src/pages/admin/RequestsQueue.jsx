import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../../supabaseClient'
import { useLang, pick, text } from '../../context/LangContext'
import StatusBadges from '../../components/StatusBadges'
import PageLoader from '../../components/PageLoader'
import { REQUEST_STATUS_OPTIONS, getRequestStatus } from '../../lib/requestStatus'
import { formatXaf, unitLabel } from '../../lib/pricing'
import { ageLabel } from '../../lib/time'

const PAGE_LIMIT = 500

function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

export default function RequestsQueue() {
  const { lang } = useLang()
  const [searchParams, setSearchParams] = useSearchParams()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  // Filters live in the URL so the dashboard can deep-link and the back
  // button restores them.
  const statusFilter = searchParams.get('status') || 'all'
  const workFilter = searchParams.get('filter') || 'all' // all | quote | express | open
  const query = searchParams.get('q') || ''
  const sort = searchParams.get('sort') || 'newest'

  function setFilter(key, value) {
    const next = new URLSearchParams(searchParams)
    if (!value || value === 'all' || (key === 'sort' && value === 'newest')) next.delete(key)
    else next.set(key, value)
    setSearchParams(next, { replace: true })
  }

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      const { data, error } = await supabase
        .from('order_items')
        .select('*, service:services(name_fr, name_en, unit_label_fr, unit_label_en), order:orders(order_ref, user:users(full_name, email, phone))')
        .order('created_at', { ascending: false })
        .limit(PAGE_LIMIT)
      if (!active) return
      if (error) console.error(error)
      setItems(data || [])
      setLoadError(Boolean(error))
      setLoading(false)
    }
    load()
    return () => { active = false }
  }, [])

  const counts = useMemo(() => {
    const result = { quote: 0, express: 0, open: 0 }
    for (const item of items) {
      const status = getRequestStatus(item)
      result[status] = (result[status] || 0) + 1
      const open = ['pending', 'paid', 'in_progress'].includes(status)
      if (open) result.open++
      if (item.needs_quote && status !== 'rejected') result.quote++
      if (item.is_express && ['paid', 'in_progress'].includes(status)) result.express++
    }
    return result
  }, [items])

  const filtered = useMemo(() => {
    const needle = normalize(query.trim())
    const list = items.filter((i) => {
      const status = getRequestStatus(i)
      if (statusFilter !== 'all' && status !== statusFilter) return false
      if (workFilter === 'quote' && !(i.needs_quote && status !== 'rejected')) return false
      if (workFilter === 'express' && !(i.is_express && ['paid', 'in_progress'].includes(status))) return false
      if (workFilter === 'open' && !['pending', 'paid', 'in_progress'].includes(status)) return false
      if (!needle) return true
      const haystack = normalize([
        i.order?.order_ref,
        i.order?.user?.full_name,
        i.order?.user?.email,
        i.order?.user?.phone,
        i.service?.name_fr,
        i.service?.name_en
      ].join(' '))
      return haystack.includes(needle)
    })
    if (sort === 'oldest') list.reverse()
    return list
  }, [items, statusFilter, workFilter, query, sort])

  const quickFilters = [
    ['all', text(lang, 'Toutes', 'All'), items.length],
    ['open', text(lang, 'Ouvertes', 'Open'), counts.open],
    ['quote', text(lang, 'Devis à établir', 'Quotes to prepare'), counts.quote],
    ['express', 'Express', counts.express]
  ]

  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold">{text(lang, 'Demandes', 'Requests')}</h1>

      <div className="mb-3 flex flex-wrap gap-2">
        {quickFilters.map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter('filter', value)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${workFilter === value ? 'bg-oasis-blue text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:ring-oasis-blue'}`}
          >
            {label} <span className="opacity-70">({count})</span>
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <input
          type="search"
          className="input sm:max-w-xs"
          placeholder={text(lang, 'Référence, client, téléphone, service…', 'Reference, customer, phone, service…')}
          value={query}
          onChange={(e) => setFilter('q', e.target.value)}
          aria-label={text(lang, 'Rechercher une demande', 'Search requests')}
        />
        <select
          className="input sm:w-auto"
          value={statusFilter}
          onChange={(e) => setFilter('status', e.target.value)}
          aria-label={text(lang, 'Filtrer par statut', 'Filter by status')}
        >
          <option value="all">{text(lang, 'Tous les statuts', 'All statuses')}</option>
          {REQUEST_STATUS_OPTIONS.map((status) => (
            <option key={status.value} value={status.value}>
              {lang === 'en' ? status.labelEn : status.labelFr} ({counts[status.value] || 0})
            </option>
          ))}
        </select>
        <select className="input sm:w-auto" value={sort} onChange={(e) => setFilter('sort', e.target.value)} aria-label={text(lang, 'Trier', 'Sort')}>
          <option value="newest">{text(lang, 'Plus récentes', 'Newest first')}</option>
          <option value="oldest">{text(lang, 'Plus anciennes', 'Oldest first')}</option>
        </select>
      </div>

      {loading ? (
        <PageLoader />
      ) : loadError ? (
        <div role="alert" className="card text-sm text-red-600">
          {text(lang, 'Impossible de charger les demandes. Rechargez la page.', 'Could not load requests. Reload the page.')}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2">Client</th>
                <th className="px-4 py-2">Service</th>
                <th className="px-4 py-2">{text(lang, 'Réf.', 'Ref.')}</th>
                <th className="px-4 py-2 text-right">{text(lang, 'Montant', 'Amount')}</th>
                <th className="px-4 py-2">{text(lang, 'Statut', 'Status')}</th>
                <th className="px-4 py-2">{text(lang, 'Reçue', 'Received')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{item.order?.user?.full_name || '—'}</div>
                    <div className="text-xs text-slate-500">{item.order?.user?.phone || item.order?.user?.email}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <Link to={`/admin/requests/${item.id}`} className="font-medium text-slate-800 no-underline hover:text-oasis-blue">
                      {pick(item.service, 'name', lang)}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10px] font-bold uppercase">
                      {item.quantity > 1 && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{item.quantity} {unitLabel(item.service, lang, item.quantity)}</span>}
                      {item.is_express && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">Express</span>}
                      {item.needs_quote && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">{text(lang, 'Devis', 'Quote')}</span>}
                      {item.parent_item_id && <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-700">{text(lang, 'Liée', 'Linked')}</span>}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">{item.order?.order_ref}</td>
                  <td className="px-4 py-2.5 text-right font-semibold">{item.needs_quote ? '—' : formatXaf(item.price_at_order)}</td>
                  <td className="px-4 py-2.5">
                    <StatusBadges item={item} />
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">
                    {ageLabel(item.created_at, lang)}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    {text(lang, 'Aucune demande.', 'No requests.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {items.length === PAGE_LIMIT && (
        <p className="mt-3 text-xs text-slate-500">
          {text(lang, `Affichage des ${PAGE_LIMIT} demandes les plus récentes.`, `Showing the ${PAGE_LIMIT} most recent requests.`)}
        </p>
      )}
    </div>
  )
}
