import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../supabaseClient'
import { text } from '../../context/LangContext'
import { Spinner } from '../../components/PageLoader'

// Purpose values used by the catalogue's "Motif de la demande" lists.
const PURPOSES = [
  ['studies', 'Études', 'Studies'],
  ['immigration', 'Immigration / visa', 'Immigration / visa'],
  ['employment', 'Emploi', 'Employment'],
  ['marriage', 'Mariage', 'Marriage'],
  ['exam', 'Concours', 'Exams'],
  ['inheritance', 'Succession', 'Inheritance']
]

const lines = (value) => String(value || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)

// Second-level settings of a service: the linked procedures customers can
// add in one click (translation, MINREX…) and the "What's included" list.
export default function ServiceOptionsEditor({ service, allServices, lang, toast, onSaved }) {
  const [links, setLinks] = useState([])
  const [loading, setLoading] = useState(true)
  const [newAddon, setNewAddon] = useState('')
  const [busy, setBusy] = useState(false)
  const [includedFr, setIncludedFr] = useState((service.included_fr || []).join('\n'))
  const [includedEn, setIncludedEn] = useState((service.included_en || []).join('\n'))

  useEffect(() => {
    setIncludedFr((service.included_fr || []).join('\n'))
    setIncludedEn((service.included_en || []).join('\n'))
  }, [service])

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('service_addons')
      .select('addon_service_id, sort_order, recommended_for, addon:services!service_addons_addon_service_id_fkey(name_fr, is_active, pricing_mode)')
      .eq('service_id', service.id)
      .order('sort_order')
    if (error) toast.error(text(lang, 'Démarches liées indisponibles : appliquez la migration 0012.', 'Linked steps unavailable: apply migration 0012.'))
    setLinks(data || [])
    setLoading(false)
  }, [service.id, lang, toast])

  useEffect(() => { setLoading(true); load() }, [load])

  const candidates = useMemo(() => {
    const linked = new Set(links.map((l) => l.addon_service_id))
    return allServices
      .filter((s) => s.id !== service.id && !linked.has(s.id))
      .sort((a, b) => a.name_fr.localeCompare(b.name_fr))
  }, [allServices, links, service.id])

  async function addLink() {
    if (!newAddon) return
    setBusy(true)
    const { error } = await supabase.from('service_addons').insert({
      service_id: service.id,
      addon_service_id: newAddon,
      sort_order: links.length
    })
    setBusy(false)
    if (error) {
      toast.error(text(lang, 'Ajout impossible.', 'Could not add.'))
      return
    }
    setNewAddon('')
    load()
  }

  async function updateLink(link, patch) {
    const { error } = await supabase
      .from('service_addons')
      .update(patch)
      .eq('service_id', service.id)
      .eq('addon_service_id', link.addon_service_id)
    if (error) {
      toast.error(text(lang, 'Mise à jour impossible.', 'Could not update.'))
      return
    }
    load()
  }

  async function removeLink(link) {
    const { error } = await supabase
      .from('service_addons')
      .delete()
      .eq('service_id', service.id)
      .eq('addon_service_id', link.addon_service_id)
    if (error) {
      toast.error(text(lang, 'Suppression impossible.', 'Could not remove.'))
      return
    }
    load()
  }

  function toggleRecommendation(link, purpose) {
    const current = link.recommended_for || []
    const next = current.includes(purpose) ? current.filter((p) => p !== purpose) : [...current, purpose]
    updateLink(link, { recommended_for: next })
  }

  async function saveIncluded(e) {
    e.preventDefault()
    setBusy(true)
    const fr = lines(includedFr)
    const en = lines(includedEn)
    const { error } = await supabase
      .from('services')
      .update({ included_fr: fr.length ? fr : null, included_en: en.length ? en : null })
      .eq('id', service.id)
    setBusy(false)
    if (error) {
      toast.error(text(lang, 'Enregistrement impossible.', 'Could not save.'))
      return
    }
    toast.success(text(lang, 'Liste « inclus » enregistrée.', '“Included” list saved.'))
    onSaved?.()
  }

  const includedDirty = includedFr !== (service.included_fr || []).join('\n') || includedEn !== (service.included_en || []).join('\n')

  return (
    <div className="mt-4 space-y-8">
      <section>
        <h3 className="font-bold">{text(lang, 'Démarches complémentaires', 'Additional steps')}</h3>
        <p className="mb-3 text-sm text-slate-600">
          {text(lang, 'Proposées en un clic sur la page du service (ex. : traduction, légalisation MINREX). Elles réutilisent les documents de la demande principale. « Recommandé » met en avant la démarche selon le motif choisi par le client.', 'Offered in one click on the service page (e.g. translation, MINREX legalisation). They reuse the main request’s documents. “Recommended” highlights the step for the purpose the customer picks.')}
        </p>
        {loading ? (
          <Spinner className="h-5 w-5 text-oasis-blue" />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {links.map((link, index) => (
              <li key={link.addon_service_id} className="space-y-2 p-3">
                <div className="flex items-center gap-3">
                  <div className="flex flex-col">
                    <button type="button" disabled={index === 0} onClick={() => { updateLink(link, { sort_order: index - 1 }); updateLink(links[index - 1], { sort_order: index }) }} className="px-1 text-xs text-slate-400 hover:text-oasis-blue disabled:opacity-30" aria-label={text(lang, 'Monter', 'Move up')}>▲</button>
                    <button type="button" disabled={index === links.length - 1} onClick={() => { updateLink(link, { sort_order: index + 1 }); updateLink(links[index + 1], { sort_order: index }) }} className="px-1 text-xs text-slate-400 hover:text-oasis-blue disabled:opacity-30" aria-label={text(lang, 'Descendre', 'Move down')}>▼</button>
                  </div>
                  <span className={`min-w-0 flex-1 truncate text-sm font-semibold ${link.addon?.is_active ? 'text-slate-800' : 'text-slate-400'}`}>
                    {link.addon?.name_fr}
                    {!link.addon?.is_active && <span className="ml-2 text-xs font-normal">({text(lang, 'masqué — non proposé', 'hidden — not offered')})</span>}
                  </span>
                  <button type="button" onClick={() => removeLink(link)} className="text-sm text-red-500">{text(lang, 'Retirer', 'Remove')}</button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-7">
                  <span className="text-xs text-slate-500">{text(lang, 'Recommandé pour :', 'Recommended for:')}</span>
                  {PURPOSES.map(([value, fr, en]) => {
                    const on = (link.recommended_for || []).includes(value)
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => toggleRecommendation(link, value)}
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 transition ${on ? 'bg-amber-100 text-amber-800 ring-amber-300' : 'bg-white text-slate-500 ring-slate-200 hover:ring-amber-300'}`}
                      >
                        {lang === 'en' ? en : fr}
                      </button>
                    )
                  })}
                </div>
              </li>
            ))}
            {links.length === 0 && <li className="p-4 text-center text-sm text-slate-400">{text(lang, 'Aucune démarche liée.', 'No linked steps.')}</li>}
          </ul>
        )}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <select className="input" value={newAddon} onChange={(e) => setNewAddon(e.target.value)}>
            <option value="">{text(lang, '— Choisir un service à proposer —', '— Pick a service to offer —')}</option>
            {candidates.map((s) => <option key={s.id} value={s.id}>{s.name_fr}{s.is_active ? '' : ' (masqué)'}</option>)}
          </select>
          <button type="button" onClick={addLink} disabled={!newAddon || busy} className="btn-outline shrink-0 !py-2 text-sm">+ {text(lang, 'Lier', 'Link')}</button>
        </div>
      </section>

      <form onSubmit={saveIncluded}>
        <h3 className="font-bold">{text(lang, 'Ce qui est inclus', 'What’s included')}</h3>
        <p className="mb-3 text-sm text-slate-600">{text(lang, 'Une étape par ligne, affichée en liste cochée sur la page du service.', 'One step per line, shown as a checklist on the service page.')}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="label">FR</span><textarea className="input" rows={5} value={includedFr} onChange={(e) => setIncludedFr(e.target.value)} placeholder={'Vérification des pièces\nDépôt et suivi\nScan PDF'} /></label>
          <label className="block"><span className="label">EN</span><textarea className="input" rows={5} value={includedEn} onChange={(e) => setIncludedEn(e.target.value)} placeholder={'Document check\nFiling and follow-up\nPDF scan'} /></label>
        </div>
        <div className="mt-3 flex justify-end">
          <button disabled={!includedDirty || busy} className="btn-primary !px-4 !py-2 text-sm">{text(lang, 'Enregistrer', 'Save')}</button>
        </div>
      </form>
    </div>
  )
}
