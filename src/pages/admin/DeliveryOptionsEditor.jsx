import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../supabaseClient'
import { useLang, text } from '../../context/LangContext'
import { useToast } from '../../context/ToastContext'
import { Spinner } from '../../components/PageLoader'

const blank = { code: '', label_fr: '', label_en: '', description_fr: '', description_en: '', fee_xaf: '0', requires_address: false, is_quote: false, active: true }

function toDraft(option) {
  return {
    ...option,
    fee_xaf: String(Math.round(Number(option.fee_xaf) || 0)),
    description_fr: option.description_fr || '',
    description_en: option.description_en || ''
  }
}

// Delivery modes offered in the cart (pick-up, home delivery, shipping…).
// Codes are referenced by existing orders, so options are deactivated
// rather than deleted.
export default function DeliveryOptionsEditor() {
  const { lang } = useLang()
  const toast = useToast()
  const [options, setOptions] = useState([])
  const [drafts, setDrafts] = useState({})
  const [savingCode, setSavingCode] = useState('')
  const [adding, setAdding] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('delivery_options').select('*').order('sort_order')
    if (error) {
      toast.error(text(lang, 'Modes de livraison indisponibles : appliquez la migration 0010.', 'Delivery modes unavailable: apply migration 0010.'))
      return
    }
    setOptions(data || [])
    setDrafts(Object.fromEntries((data || []).map((o) => [o.code, toDraft(o)])))
  }, [lang, toast])

  useEffect(() => { load() }, [load])

  function set(code, field, value) {
    setDrafts((current) => ({ ...current, [code]: { ...current[code], [field]: value } }))
  }

  function payloadOf(draft) {
    return {
      label_fr: draft.label_fr.trim(),
      label_en: draft.label_en.trim(),
      description_fr: draft.description_fr.trim() || null,
      description_en: draft.description_en.trim() || null,
      fee_xaf: Math.max(0, Math.round(Number(draft.fee_xaf) || 0)),
      requires_address: Boolean(draft.requires_address),
      is_quote: Boolean(draft.is_quote),
      active: Boolean(draft.active)
    }
  }

  async function save(code) {
    const draft = drafts[code]
    if (!draft.label_fr.trim() || !draft.label_en.trim()) {
      toast.error(text(lang, 'Libellés FR et EN obligatoires.', 'French and English labels are required.'))
      return
    }
    setSavingCode(code)
    const { error } = await supabase.from('delivery_options').update(payloadOf(draft)).eq('code', code)
    setSavingCode('')
    if (error) {
      toast.error(text(lang, 'Enregistrement impossible.', 'Could not save.'))
      return
    }
    toast.success(text(lang, 'Mode de livraison enregistré.', 'Delivery mode saved.'))
    load()
  }

  async function create() {
    const code = adding.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')
    if (!code || !adding.label_fr.trim() || !adding.label_en.trim()) {
      toast.error(text(lang, 'Code et libellés obligatoires.', 'Code and labels are required.'))
      return
    }
    setSavingCode('new')
    const { error } = await supabase.from('delivery_options').insert({ code, sort_order: options.length, ...payloadOf(adding) })
    setSavingCode('')
    if (error) {
      toast.error(error.code === '23505' ? text(lang, 'Ce code existe déjà.', 'This code already exists.') : text(lang, 'Création impossible.', 'Could not create.'))
      return
    }
    setAdding(null)
    load()
  }

  function renderFields(draft, onChange) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="label">{text(lang, 'Libellé (FR)', 'Label (FR)')}</span><input className="input" value={draft.label_fr} onChange={(e) => onChange('label_fr', e.target.value)} /></label>
        <label className="block"><span className="label">{text(lang, 'Libellé (EN)', 'Label (EN)')}</span><input className="input" value={draft.label_en} onChange={(e) => onChange('label_en', e.target.value)} /></label>
        <label className="block"><span className="label">{text(lang, 'Description (FR)', 'Description (FR)')}</span><input className="input" value={draft.description_fr} onChange={(e) => onChange('description_fr', e.target.value)} /></label>
        <label className="block"><span className="label">{text(lang, 'Description (EN)', 'Description (EN)')}</span><input className="input" value={draft.description_en} onChange={(e) => onChange('description_en', e.target.value)} /></label>
        <label className="block"><span className="label">{text(lang, 'Frais (FCFA)', 'Fee (FCFA)')}</span><input type="number" min="0" className="input" value={draft.fee_xaf} disabled={draft.is_quote} onChange={(e) => onChange('fee_xaf', e.target.value)} /></label>
        <div className="flex flex-wrap items-end gap-4 pb-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-[#1F4A37]" checked={draft.requires_address} onChange={(e) => onChange('requires_address', e.target.checked)} />{text(lang, 'Adresse requise', 'Address required')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-[#1F4A37]" checked={draft.is_quote} onChange={(e) => onChange('is_quote', e.target.checked)} />{text(lang, 'Sur devis', 'On quote')}</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-[#1F4A37]" checked={draft.active} onChange={(e) => onChange('active', e.target.checked)} />{text(lang, 'Proposé', 'Offered')}</label>
        </div>
      </div>
    )
  }

  return (
    <section className="max-w-3xl">
      <h2 className="text-lg font-bold">{text(lang, 'Modes de livraison', 'Delivery modes')}</h2>
      <p className="mb-4 text-sm text-slate-600">
        {text(lang, 'Proposés dans le panier. Le prix d’un mode « sur devis » se fixe dans chaque demande.', 'Offered in the cart. The price of an “on quote” mode is set on each request.')}
      </p>
      <div className="space-y-3">
        {options.map((option) => {
          const draft = drafts[option.code]
          if (!draft) return null
          const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(option))
          return (
            <div key={option.code} className={`rounded-2xl border bg-white p-4 ${option.active ? 'border-slate-200' : 'border-dashed border-slate-300 opacity-80'}`}>
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-slate-500">{option.code}</span>
                <button type="button" disabled={!dirty || savingCode === option.code} onClick={() => save(option.code)} className="btn-primary !px-3 !py-1.5 text-sm">
                  {savingCode === option.code && <Spinner className="h-4 w-4" />}
                  {text(lang, 'Enregistrer', 'Save')}
                </button>
              </div>
              {renderFields(draft, (field, value) => set(option.code, field, value))}
            </div>
          )
        })}
        {adding ? (
          <div className="rounded-2xl border border-oasis-blue/30 bg-oasis-blue-light/30 p-4">
            <label className="mb-3 block max-w-xs"><span className="label">{text(lang, 'Code (unique)', 'Code (unique)')}</span><input className="input" value={adding.code} onChange={(e) => setAdding((c) => ({ ...c, code: e.target.value }))} placeholder="ex. bafoussam" /></label>
            {renderFields(adding, (field, value) => setAdding((c) => ({ ...c, [field]: value })))}
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setAdding(null)} className="btn-outline !px-3 !py-1.5 text-sm">{text(lang, 'Annuler', 'Cancel')}</button>
              <button type="button" onClick={create} disabled={savingCode === 'new'} className="btn-primary !px-3 !py-1.5 text-sm">{text(lang, 'Créer', 'Create')}</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setAdding({ ...blank })} className="btn-outline !py-2 text-sm">+ {text(lang, 'Ajouter un mode de livraison', 'Add a delivery mode')}</button>
        )}
      </div>
    </section>
  )
}
