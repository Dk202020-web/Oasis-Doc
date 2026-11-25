import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../supabaseClient'
import { useLang, text } from '../../context/LangContext'
import { useToast } from '../../context/ToastContext'
import PageLoader, { Spinner } from '../../components/PageLoader'
import { REQUIREMENT_TYPES } from '../../components/RequirementField'
import { getCategoryImageUrl } from '../../lib/categoryImage'
import { formatXaf, priceServiceLine, processingLabel } from '../../lib/pricing'
import ServiceOptionsEditor from './ServiceOptionsEditor'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

const toNum = (value, fallback = 0) => {
  const n = Number(String(value ?? '').replace(/[\s,]/g, ''))
  return Number.isFinite(n) ? n : fallback
}
const toIntOrNull = (value) => (String(value ?? '').trim() === '' ? null : Math.round(toNum(value)))
const str = (value) => (value === null || value === undefined ? '' : String(value))
const sortBy = (list) => [...(list || [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.name_fr || a.label_fr).localeCompare(String(b.name_fr || b.label_fr)))

function useDraft(source) {
  const [draft, setDraft] = useState(source)
  useEffect(() => setDraft(source), [source])
  const set = useCallback((field, value) => setDraft((current) => ({ ...current, [field]: value })), [])
  const dirty = JSON.stringify(draft) !== JSON.stringify(source)
  return [draft, set, dirty, () => setDraft(source)]
}

// Maps database errors to something an admin can act on.
function dbErrorMessage(error, lang, fallback) {
  if (error?.code === '23505') return text(lang, 'Ce slug ou cette clé est déjà utilisé : choisissez-en un autre.', 'This slug or key is already used: choose another one.')
  if (error?.code === '23503') return text(lang, 'Élément lié à des commandes existantes : désactivez-le au lieu de le supprimer.', 'Linked to existing orders: deactivate it instead of deleting it.')
  if (error?.code === '23514') return text(lang, 'Valeurs incohérentes (ex. : maximum d’unités inférieur aux unités incluses, montant négatif).', 'Inconsistent values (e.g. max units below included units, negative amount).')
  return fallback
}

// ---------------------------------------------------------------------------
// Small form primitives
// ---------------------------------------------------------------------------

function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  )
}

function TextInput({ value, onChange, ...props }) {
  return <input className="input" value={str(value)} onChange={(e) => onChange(e.target.value)} {...props} />
}

function NumberInput({ value, onChange, ...props }) {
  return <input type="number" className="input" value={str(value)} onChange={(e) => onChange(e.target.value)} {...props} />
}

function TextArea({ value, onChange, rows = 3, ...props }) {
  return <textarea className="input" rows={rows} value={str(value)} onChange={(e) => onChange(e.target.value)} {...props} />
}

function Toggle({ checked, onChange, label, hint }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#07864A]" checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="font-semibold text-slate-800">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  )
}

function FormActions({ dirty, saving, onReset, onDelete, deleteLabel, lang }) {
  return (
    <div className="sticky bottom-0 -mx-5 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-5 py-3 backdrop-blur">
      <div>
        {onDelete && (
          <button type="button" onClick={onDelete} className="text-sm font-semibold text-red-600 hover:underline">
            {deleteLabel || text(lang, 'Supprimer', 'Delete')}
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        {dirty && <span className="text-xs font-semibold text-amber-700">{text(lang, 'Modifications non enregistrées', 'Unsaved changes')}</span>}
        {dirty && onReset && (
          <button type="button" onClick={onReset} className="btn-outline !px-3 !py-2 text-sm">{text(lang, 'Annuler', 'Cancel')}</button>
        )}
        <button type="submit" disabled={saving || !dirty} className="btn-primary !px-4 !py-2 text-sm">
          {saving && <Spinner className="h-4 w-4" />}
          {text(lang, 'Enregistrer', 'Save')}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Category editor
// ---------------------------------------------------------------------------

function categoryDraft(category, nextSort) {
  return {
    name_fr: str(category?.name_fr),
    name_en: str(category?.name_en),
    slug: str(category?.slug),
    icon: str(category?.icon || '📄'),
    description_fr: str(category?.description_fr),
    description_en: str(category?.description_en),
    sort_order: str(category?.sort_order ?? nextSort ?? 0),
    is_active: category ? category.is_active : true
  }
}

function CategoryEditor({ category, nextSort, onSaved, onDeleted, lang, toast }) {
  const source = useMemo(() => categoryDraft(category, nextSort), [category, nextSort])
  const [draft, set, dirty, reset] = useDraft(source)
  const [imageFile, setImageFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!imageFile) { setPreview(''); return undefined }
    const url = URL.createObjectURL(imageFile)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [imageFile])

  async function save(e) {
    e.preventDefault()
    if (!draft.name_fr.trim() || !draft.name_en.trim()) {
      toast.error(text(lang, 'Nom FR et EN obligatoires.', 'French and English names are required.'))
      return
    }
    const slug = slugify(draft.slug || draft.name_fr)
    setSaving(true)
    let image_path = category?.image_path ?? null
    if (imageFile) {
      const ext = (imageFile.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '')
      const path = `${slug}-${Date.now()}.${ext}`
      const { error: uploadError } = await supabase.storage.from('category-images').upload(path, imageFile, { upsert: true })
      if (uploadError) {
        setSaving(false)
        toast.error(text(lang, 'Impossible de téléverser l’image.', 'Could not upload the image.'))
        return
      }
      image_path = path
    }
    const payload = {
      name_fr: draft.name_fr.trim(),
      name_en: draft.name_en.trim(),
      slug,
      icon: draft.icon.trim() || '📄',
      description_fr: draft.description_fr.trim() || null,
      description_en: draft.description_en.trim() || null,
      sort_order: Math.round(toNum(draft.sort_order)),
      is_active: draft.is_active,
      image_path
    }
    const request = category
      ? supabase.from('categories').update(payload).eq('id', category.id).select().single()
      : supabase.from('categories').insert(payload).select().single()
    const { data, error } = await request
    setSaving(false)
    if (error) {
      console.error(error)
      toast.error(dbErrorMessage(error, lang, text(lang, 'Enregistrement impossible.', 'Could not save.')))
      return
    }
    setImageFile(null)
    toast.success(text(lang, 'Catégorie enregistrée.', 'Category saved.'))
    onSaved({ type: 'category', id: data.id })
  }

  async function remove() {
    if (!window.confirm(text(lang, `Supprimer « ${category.name_fr} » et toutes ses sections et services ?`, `Delete "${category.name_fr}" and all its sections and services?`))) return
    const { error } = await supabase.from('categories').delete().eq('id', category.id)
    if (error) {
      toast.error(dbErrorMessage(error, lang, text(lang, 'Suppression impossible.', 'Could not delete.')))
      return
    }
    toast.success(text(lang, 'Catégorie supprimée.', 'Category deleted.'))
    onDeleted()
  }

  return (
    <form onSubmit={save}>
      <h2 className="text-lg font-bold">{category ? text(lang, 'Catégorie', 'Category') : text(lang, 'Nouvelle catégorie', 'New category')}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label={text(lang, 'Nom (FR)', 'Name (FR)')}><TextInput value={draft.name_fr} onChange={(v) => set('name_fr', v)} required /></Field>
        <Field label={text(lang, 'Nom (EN)', 'Name (EN)')}><TextInput value={draft.name_en} onChange={(v) => set('name_en', v)} required /></Field>
        <Field label="Slug (URL)" hint={`/services/${slugify(draft.slug || draft.name_fr) || '…'}`}><TextInput value={draft.slug} onChange={(v) => set('slug', v)} placeholder={slugify(draft.name_fr)} /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label={text(lang, 'Icône', 'Icon')}><TextInput value={draft.icon} onChange={(v) => set('icon', v)} maxLength={4} /></Field>
          <Field label={text(lang, 'Ordre', 'Order')}><NumberInput value={draft.sort_order} onChange={(v) => set('sort_order', v)} /></Field>
        </div>
        <Field label={text(lang, 'Description (FR)', 'Description (FR)')} className="sm:col-span-2"><TextArea value={draft.description_fr} onChange={(v) => set('description_fr', v)} rows={2} /></Field>
        <Field label={text(lang, 'Description (EN)', 'Description (EN)')} className="sm:col-span-2"><TextArea value={draft.description_en} onChange={(v) => set('description_en', v)} rows={2} /></Field>
        <div className="sm:col-span-2 flex items-center gap-4 rounded-xl border border-slate-200 p-3">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-50">
            <img src={preview || getCategoryImageUrl(category || {}, toNum(draft.sort_order))} alt="" className="h-full w-full object-contain p-1" />
          </div>
          <Field label={text(lang, 'Illustration', 'Illustration')} hint={text(lang, 'PNG ou JPG, fond transparent de préférence.', 'PNG or JPG, ideally with a transparent background.')}>
            <input type="file" accept="image/*" className="text-sm" onChange={(e) => setImageFile(e.target.files?.[0] || null)} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Toggle checked={draft.is_active} onChange={(v) => set('is_active', v)} label={text(lang, 'Visible par les clients', 'Visible to customers')} />
        </div>
      </div>
      <FormActions lang={lang} dirty={dirty || Boolean(imageFile)} saving={saving} onReset={() => { reset(); setImageFile(null) }} onDelete={category ? remove : null} />
    </form>
  )
}

// ---------------------------------------------------------------------------
// Section editor
// ---------------------------------------------------------------------------

function SectionEditor({ section, categoryId, categories, nextSort, onSaved, onDeleted, lang, toast }) {
  const source = useMemo(() => ({
    category_id: section?.category_id || categoryId || '',
    name_fr: str(section?.name_fr),
    name_en: str(section?.name_en),
    slug: str(section?.slug),
    description_fr: str(section?.description_fr),
    description_en: str(section?.description_en),
    sort_order: str(section?.sort_order ?? nextSort ?? 0),
    is_active: section ? section.is_active !== false : true
  }), [section, categoryId, nextSort])
  const [draft, set, dirty, reset] = useDraft(source)
  const [saving, setSaving] = useState(false)

  async function save(e) {
    e.preventDefault()
    if (!draft.name_fr.trim() || !draft.name_en.trim() || !draft.category_id) {
      toast.error(text(lang, 'Catégorie et noms FR / EN obligatoires.', 'Category and French / English names are required.'))
      return
    }
    setSaving(true)
    const payload = {
      category_id: draft.category_id,
      name_fr: draft.name_fr.trim(),
      name_en: draft.name_en.trim(),
      slug: slugify(draft.slug) || null,
      description_fr: draft.description_fr.trim() || null,
      description_en: draft.description_en.trim() || null,
      sort_order: Math.round(toNum(draft.sort_order)),
      is_active: draft.is_active
    }
    const request = section
      ? supabase.from('service_sections').update(payload).eq('id', section.id).select().single()
      : supabase.from('service_sections').insert(payload).select().single()
    const { data, error } = await request
    setSaving(false)
    if (error) {
      console.error(error)
      toast.error(dbErrorMessage(error, lang, text(lang, 'Enregistrement impossible.', 'Could not save.')))
      return
    }
    toast.success(text(lang, 'Section enregistrée.', 'Section saved.'))
    onSaved({ type: 'section', id: data.id })
  }

  async function remove() {
    if (!window.confirm(text(lang, `Supprimer la section « ${section.name_fr} » et ses services ?`, `Delete section "${section.name_fr}" and its services?`))) return
    const { error } = await supabase.from('service_sections').delete().eq('id', section.id)
    if (error) {
      toast.error(dbErrorMessage(error, lang, text(lang, 'Suppression impossible.', 'Could not delete.')))
      return
    }
    toast.success(text(lang, 'Section supprimée.', 'Section deleted.'))
    onDeleted()
  }

  return (
    <form onSubmit={save}>
      <h2 className="text-lg font-bold">{section ? text(lang, 'Section', 'Section') : text(lang, 'Nouvelle section', 'New section')}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label={text(lang, 'Catégorie', 'Category')} className="sm:col-span-2">
          <select className="input" value={draft.category_id} onChange={(e) => set('category_id', e.target.value)}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name_fr}</option>)}
          </select>
        </Field>
        <Field label={text(lang, 'Nom (FR)', 'Name (FR)')}><TextInput value={draft.name_fr} onChange={(v) => set('name_fr', v)} required /></Field>
        <Field label={text(lang, 'Nom (EN)', 'Name (EN)')}><TextInput value={draft.name_en} onChange={(v) => set('name_en', v)} required /></Field>
        <Field label={text(lang, 'Identifiant (slug)', 'Identifier (slug)')} hint={text(lang, 'Facultatif, utilisé pour les ancres de page.', 'Optional, used for page anchors.')}><TextInput value={draft.slug} onChange={(v) => set('slug', v)} /></Field>
        <Field label={text(lang, 'Ordre', 'Order')}><NumberInput value={draft.sort_order} onChange={(v) => set('sort_order', v)} /></Field>
        <Field label={text(lang, 'Description (FR)', 'Description (FR)')} className="sm:col-span-2"><TextArea value={draft.description_fr} onChange={(v) => set('description_fr', v)} rows={2} /></Field>
        <Field label={text(lang, 'Description (EN)', 'Description (EN)')} className="sm:col-span-2"><TextArea value={draft.description_en} onChange={(v) => set('description_en', v)} rows={2} /></Field>
        <div className="sm:col-span-2"><Toggle checked={draft.is_active} onChange={(v) => set('is_active', v)} label={text(lang, 'Visible par les clients', 'Visible to customers')} /></div>
      </div>
      <FormActions lang={lang} dirty={dirty} saving={saving} onReset={reset} onDelete={section ? remove : null} />
    </form>
  )
}

// ---------------------------------------------------------------------------
// Service editor (general, pricing, form fields)
// ---------------------------------------------------------------------------

function serviceDraft(service, sectionId, nextSort) {
  return {
    section_id: service?.section_id || sectionId || '',
    name_fr: str(service?.name_fr),
    name_en: str(service?.name_en),
    slug: str(service?.slug),
    description_fr: str(service?.description_fr),
    description_en: str(service?.description_en),
    issuing_authority_fr: str(service?.issuing_authority_fr),
    issuing_authority_en: str(service?.issuing_authority_en),
    sort_order: str(service?.sort_order ?? nextSort ?? 0),
    is_active: service ? service.is_active : false,
    is_featured: Boolean(service?.is_featured),
    requires_original: Boolean(service?.requires_original),
    requires_presence: Boolean(service?.requires_presence),
    pricing_mode: service?.pricing_mode || 'fixed',
    price_xaf: str(service?.price_xaf ?? 0),
    commission_xaf: str(service?.commission_xaf ?? 0),
    official_fees_xaf: str(service?.official_fees_xaf ?? 0),
    unit_label_fr: str(service?.unit_label_fr),
    unit_label_en: str(service?.unit_label_en),
    included_units: str(service?.included_units ?? 1),
    unit_price_xaf: str(service?.unit_price_xaf ?? 0),
    unit_official_fees_xaf: str(service?.unit_official_fees_xaf ?? 0),
    max_units: str(service?.max_units ?? 1),
    processing_days_min: str(service?.processing_days_min),
    processing_days_max: str(service?.processing_days_max),
    express_available: Boolean(service?.express_available),
    express_fee_xaf: str(service?.express_fee_xaf ?? 0),
    express_days_max: str(service?.express_days_max),
    external_fees_note_fr: str(service?.external_fees_note_fr),
    external_fees_note_en: str(service?.external_fees_note_en),
    body_delay_fr: str(service?.body_delay_fr),
    body_delay_en: str(service?.body_delay_en)
  }
}

function servicePayload(draft) {
  const perUnit = draft.pricing_mode === 'per_unit'
  const included = perUnit ? Math.max(1, Math.round(toNum(draft.included_units, 1))) : 1
  return {
    section_id: draft.section_id,
    name_fr: draft.name_fr.trim(),
    name_en: draft.name_en.trim(),
    slug: slugify(draft.slug || draft.name_fr) || null,
    description_fr: draft.description_fr.trim(),
    description_en: draft.description_en.trim(),
    issuing_authority_fr: draft.issuing_authority_fr.trim() || null,
    issuing_authority_en: draft.issuing_authority_en.trim() || null,
    sort_order: Math.round(toNum(draft.sort_order)),
    is_active: draft.is_active,
    is_featured: draft.is_featured,
    requires_original: draft.requires_original,
    requires_presence: draft.requires_presence,
    pricing_mode: draft.pricing_mode,
    price_xaf: draft.pricing_mode === 'quote' ? 0 : toNum(draft.price_xaf),
    commission_xaf: draft.pricing_mode === 'quote' ? 0 : toNum(draft.commission_xaf),
    official_fees_xaf: draft.pricing_mode === 'quote' ? 0 : toNum(draft.official_fees_xaf),
    unit_label_fr: perUnit ? draft.unit_label_fr.trim() || null : null,
    unit_label_en: perUnit ? draft.unit_label_en.trim() || null : null,
    included_units: included,
    unit_price_xaf: perUnit ? toNum(draft.unit_price_xaf) : 0,
    unit_official_fees_xaf: perUnit ? toNum(draft.unit_official_fees_xaf) : 0,
    max_units: perUnit ? Math.max(included, Math.round(toNum(draft.max_units, included))) : 1,
    processing_days_min: toIntOrNull(draft.processing_days_min),
    processing_days_max: toIntOrNull(draft.processing_days_max),
    express_available: draft.pricing_mode !== 'quote' && draft.express_available,
    express_fee_xaf: draft.express_available ? toNum(draft.express_fee_xaf) : 0,
    express_days_max: draft.express_available ? toIntOrNull(draft.express_days_max) : null,
    external_fees_note_fr: draft.external_fees_note_fr.trim() || null,
    external_fees_note_en: draft.external_fees_note_en.trim() || null,
    body_delay_fr: draft.body_delay_fr.trim() || null,
    body_delay_en: draft.body_delay_en.trim() || null
  }
}

function validateService(payload, lang) {
  if (!payload.name_fr || !payload.name_en) return text(lang, 'Noms FR et EN obligatoires.', 'French and English names are required.')
  if (!payload.section_id) return text(lang, 'Choisissez une section.', 'Choose a section.')
  const amounts = [payload.price_xaf, payload.commission_xaf, payload.official_fees_xaf, payload.unit_price_xaf, payload.unit_official_fees_xaf, payload.express_fee_xaf]
  if (amounts.some((n) => n < 0)) return text(lang, 'Les montants ne peuvent pas être négatifs.', 'Amounts cannot be negative.')
  if (payload.pricing_mode === 'per_unit' && !payload.unit_label_fr) return text(lang, 'Indiquez l’unité (ex. : page, copie, document).', 'Enter the unit (e.g. page, copy, document).')
  if (payload.processing_days_min != null && payload.processing_days_max != null && payload.processing_days_max < payload.processing_days_min) {
    return text(lang, 'Le délai maximum doit être supérieur au minimum.', 'The maximum timeline must be greater than the minimum.')
  }
  if (payload.is_active && payload.pricing_mode !== 'quote' && payload.price_xaf + payload.commission_xaf + payload.official_fees_xaf <= 0) {
    return text(lang, 'Un service actif à prix fixe doit avoir un prix. Utilisez « Sur devis » sinon.', 'An active fixed-price service needs a price. Use “On quote” otherwise.')
  }
  return ''
}

function PricingPreview({ draft, lang }) {
  const service = servicePayload(draft)
  const cases = service.pricing_mode === 'per_unit'
    ? [service.included_units, Math.min(service.max_units, service.included_units + 2)]
    : [1]
  return (
    <div className="rounded-xl bg-slate-50 p-4 text-sm">
      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{text(lang, 'Aperçu client', 'Customer preview')}</p>
      {service.pricing_mode === 'quote' ? (
        <p className="mt-2 font-semibold text-amber-800">{text(lang, 'Affiché « Sur devis » — le prix est fixé dans chaque demande.', 'Shown as “On quote” — the price is set on each request.')}</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {[...new Set(cases)].map((qty) => (
            <li key={qty} className="flex justify-between gap-3">
              <span>{service.pricing_mode === 'per_unit' ? `${qty} ${qty > 1 ? `${service.unit_label_fr || 'unité'}s` : service.unit_label_fr || 'unité'}` : text(lang, 'Prix', 'Price')}</span>
              <span className="font-semibold">{formatXaf(priceServiceLine(service, qty, false).total)}</span>
            </li>
          ))}
          {service.express_available && (
            <li className="flex justify-between gap-3 text-emerald-700">
              <span>{text(lang, 'Avec express', 'With express')}</span>
              <span className="font-semibold">{formatXaf(priceServiceLine(service, cases[0], true).total)}</span>
            </li>
          )}
        </ul>
      )}
      <p className="mt-2 text-xs text-slate-500">{text(lang, 'Délai affiché', 'Timeline shown')} : {processingLabel(service, lang)}</p>
    </div>
  )
}

function ServiceEditor({ service, sectionId, sections, allServices, nextSort, onSaved, onDeleted, lang, toast }) {
  const source = useMemo(() => serviceDraft(service, sectionId, nextSort), [service, sectionId, nextSort])
  const [draft, set, dirty, reset] = useDraft(source)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState('general')

  useEffect(() => { setTab('general') }, [service?.id])

  async function save(e) {
    e.preventDefault()
    const payload = servicePayload(draft)
    const problem = validateService(payload, lang)
    if (problem) {
      toast.error(problem)
      return
    }
    setSaving(true)
    const request = service
      ? supabase.from('services').update(payload).eq('id', service.id).select().single()
      : supabase.from('services').insert(payload).select().single()
    const { data, error } = await request
    setSaving(false)
    if (error) {
      console.error(error)
      toast.error(dbErrorMessage(error, lang, text(lang, 'Enregistrement impossible.', 'Could not save.')))
      return
    }
    toast.success(service ? text(lang, 'Service enregistré.', 'Service saved.') : text(lang, 'Service créé. Ajoutez maintenant ses champs.', 'Service created. Now add its fields.'))
    onSaved({ type: 'service', id: data.id })
    if (!service) setTab('fields')
  }

  async function remove() {
    if (!window.confirm(text(lang, `Supprimer « ${service.name_fr} » ?`, `Delete "${service.name_fr}"?`))) return
    const { error } = await supabase.from('services').delete().eq('id', service.id)
    if (error) {
      toast.error(dbErrorMessage(error, lang, text(lang, 'Suppression impossible.', 'Could not delete.')))
      return
    }
    toast.success(text(lang, 'Service supprimé.', 'Service deleted.'))
    onDeleted()
  }

  const tabs = [
    ['general', text(lang, 'Général', 'General')],
    ['pricing', text(lang, 'Tarif & délais', 'Pricing & timeline')],
    ['fields', text(lang, 'Formulaire client', 'Customer form')],
    ['options', text(lang, 'Démarches liées & inclus', 'Linked steps & included')]
  ]

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">{service ? service.name_fr : text(lang, 'Nouveau service', 'New service')}</h2>
          {service?.slug && service.is_active && (
            <a href={`/service/${service.slug}`} target="_blank" rel="noreferrer" className="text-xs">/service/{service.slug} ↗</a>
          )}
        </div>
        {service && !service.is_active && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">{text(lang, 'Masqué', 'Hidden')}</span>}
      </div>

      <div className="mt-4 flex gap-1 border-b border-slate-200" role="tablist">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            disabled={(key === 'fields' || key === 'options') && !service}
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition disabled:opacity-40 ${tab === key ? 'border-oasis-blue text-oasis-blue' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'fields' && service ? (
        <RequirementsEditor service={service} lang={lang} toast={toast} />
      ) : tab === 'options' && service ? (
        <ServiceOptionsEditor service={service} allServices={allServices} lang={lang} toast={toast} onSaved={() => onSaved({ type: 'service', id: service.id })} />
      ) : (
        <form onSubmit={save} className="mt-4">
          {tab === 'general' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={text(lang, 'Section', 'Section')} className="sm:col-span-2">
                <select className="input" value={draft.section_id} onChange={(e) => set('section_id', e.target.value)}>
                  {sections.map((s) => <option key={s.id} value={s.id}>{s.categoryName} › {s.name_fr}</option>)}
                </select>
              </Field>
              <Field label={text(lang, 'Nom (FR)', 'Name (FR)')}><TextInput value={draft.name_fr} onChange={(v) => set('name_fr', v)} required /></Field>
              <Field label={text(lang, 'Nom (EN)', 'Name (EN)')}><TextInput value={draft.name_en} onChange={(v) => set('name_en', v)} required /></Field>
              <Field label="Slug (URL)" hint={`/service/${slugify(draft.slug || draft.name_fr) || '…'}`}><TextInput value={draft.slug} onChange={(v) => set('slug', v)} placeholder={slugify(draft.name_fr)} /></Field>
              <Field label={text(lang, 'Ordre dans la section', 'Order in section')}><NumberInput value={draft.sort_order} onChange={(v) => set('sort_order', v)} /></Field>
              <Field label={text(lang, 'Description (FR)', 'Description (FR)')} className="sm:col-span-2"><TextArea value={draft.description_fr} onChange={(v) => set('description_fr', v)} /></Field>
              <Field label={text(lang, 'Description (EN)', 'Description (EN)')} className="sm:col-span-2"><TextArea value={draft.description_en} onChange={(v) => set('description_en', v)} /></Field>
              <Field label={text(lang, 'Autorité émettrice (FR)', 'Issuing authority (FR)')}><TextInput value={draft.issuing_authority_fr} onChange={(v) => set('issuing_authority_fr', v)} placeholder="Ex. : Tribunal de Première Instance" /></Field>
              <Field label={text(lang, 'Autorité émettrice (EN)', 'Issuing authority (EN)')}><TextInput value={draft.issuing_authority_en} onChange={(v) => set('issuing_authority_en', v)} /></Field>
              <Toggle checked={draft.requires_original} onChange={(v) => set('requires_original', v)} label={text(lang, 'Original à remettre', 'Original required')} hint={text(lang, 'Le client doit remettre le document physique.', 'The customer must hand over the physical document.')} />
              <Toggle checked={draft.requires_presence} onChange={(v) => set('requires_presence', v)} label={text(lang, 'Présence requise', 'In-person step')} hint={text(lang, 'Signature, biométrie… faites par le client.', 'Signature, biometrics… done by the customer.')} />
              <Toggle checked={draft.is_featured} onChange={(v) => set('is_featured', v)} label={text(lang, 'Mis en avant', 'Featured')} hint={text(lang, 'Affiché en premier sur la page Services.', 'Shown first on the Services page.')} />
              <Toggle checked={draft.is_active} onChange={(v) => set('is_active', v)} label={text(lang, 'Visible par les clients', 'Visible to customers')} hint={!service ? text(lang, 'Activez-le une fois les champs créés.', 'Turn on once the fields are created.') : null} />
            </div>
          )}

          {tab === 'pricing' && (
            <div className="grid gap-5 lg:grid-cols-[1fr_16rem]">
              <div className="space-y-4">
                <Field label={text(lang, 'Mode de tarification', 'Pricing mode')}>
                  <select className="input" value={draft.pricing_mode} onChange={(e) => set('pricing_mode', e.target.value)}>
                    <option value="fixed">{text(lang, 'Prix fixe', 'Fixed price')}</option>
                    <option value="per_unit">{text(lang, 'Prix par unité (page, copie, document, diplôme…)', 'Per unit (page, copy, document, diploma…)')}</option>
                    <option value="quote">{text(lang, 'Sur devis (prix fixé dans chaque demande)', 'On quote (price set on each request)')}</option>
                  </select>
                </Field>

                {draft.pricing_mode !== 'quote' && (
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label={text(lang, 'Frais de service (FCFA)', 'Service fee (FCFA)')} hint={text(lang, 'Votre rémunération.', 'Your fee.')}><NumberInput min="0" value={draft.price_xaf} onChange={(v) => set('price_xaf', v)} /></Field>
                    <Field label={text(lang, 'Commission (FCFA)', 'Commission (FCFA)')} hint={text(lang, 'Montant fixe par dossier, affiché à part.', 'Fixed amount per file, shown separately.')}><NumberInput min="0" value={draft.commission_xaf} onChange={(v) => set('commission_xaf', v)} /></Field>
                    <Field label={text(lang, 'Frais officiels (FCFA)', 'Official fees (FCFA)')} hint={text(lang, 'Timbres, vignettes, droits reversés.', 'Stamps, vignettes, duties paid on.')}><NumberInput min="0" value={draft.official_fees_xaf} onChange={(v) => set('official_fees_xaf', v)} /></Field>
                  </div>
                )}

                {draft.pricing_mode === 'per_unit' && (
                  <div className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
                    <Field label={text(lang, 'Unité (FR, singulier)', 'Unit (FR, singular)')}><TextInput value={draft.unit_label_fr} onChange={(v) => set('unit_label_fr', v)} placeholder="page" /></Field>
                    <Field label={text(lang, 'Unité (EN, singulier)', 'Unit (EN, singular)')}><TextInput value={draft.unit_label_en} onChange={(v) => set('unit_label_en', v)} placeholder="page" /></Field>
                    <Field label={text(lang, 'Unités incluses dans le prix de base', 'Units included in the base price')}><NumberInput min="1" value={draft.included_units} onChange={(v) => set('included_units', v)} /></Field>
                    <Field label={text(lang, 'Maximum par commande', 'Maximum per order')}><NumberInput min="1" value={draft.max_units} onChange={(v) => set('max_units', v)} /></Field>
                    <Field label={text(lang, 'Prix par unité supplémentaire (FCFA)', 'Price per extra unit (FCFA)')}><NumberInput min="0" value={draft.unit_price_xaf} onChange={(v) => set('unit_price_xaf', v)} /></Field>
                    <Field label={text(lang, 'Frais officiels par unité supplémentaire', 'Official fees per extra unit')}><NumberInput min="0" value={draft.unit_official_fees_xaf} onChange={(v) => set('unit_official_fees_xaf', v)} /></Field>
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={text(lang, 'Délai de l’organisme (FR)', 'Body’s processing time (FR)')} hint={text(lang, 'Affiché à part : ex. « Environ 7 semaines chez WES ».', 'Shown separately: e.g. “About 7 weeks at WES”.')}><TextInput value={draft.body_delay_fr} onChange={(v) => set('body_delay_fr', v)} /></Field>
                  <Field label={text(lang, 'Délai de l’organisme (EN)', 'Body’s processing time (EN)')}><TextInput value={draft.body_delay_en} onChange={(v) => set('body_delay_en', v)} /></Field>
                  <Field label={text(lang, 'Délai minimum (jours ouvrés)', 'Minimum timeline (business days)')}><NumberInput min="0" value={draft.processing_days_min} onChange={(v) => set('processing_days_min', v)} /></Field>
                  <Field label={text(lang, 'Délai maximum (jours ouvrés)', 'Maximum timeline (business days)')}><NumberInput min="0" value={draft.processing_days_max} onChange={(v) => set('processing_days_max', v)} /></Field>
                </div>

                {draft.pricing_mode !== 'quote' && (
                  <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                    <Toggle checked={draft.express_available} onChange={(v) => set('express_available', v)} label={text(lang, 'Proposer le traitement express', 'Offer express processing')} />
                    {draft.express_available && (
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label={text(lang, 'Supplément express (FCFA)', 'Express surcharge (FCFA)')}><NumberInput min="0" value={draft.express_fee_xaf} onChange={(v) => set('express_fee_xaf', v)} /></Field>
                        <Field label={text(lang, 'Délai express max (jours)', 'Express max timeline (days)')}><NumberInput min="0" value={draft.express_days_max} onChange={(v) => set('express_days_max', v)} /></Field>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={text(lang, 'Frais externes non encaissés (FR)', 'External fees not collected (FR)')} hint={text(lang, 'Ex. : frais WES payés par le client.', 'E.g. WES fees paid by the customer.')}><TextArea value={draft.external_fees_note_fr} onChange={(v) => set('external_fees_note_fr', v)} rows={2} /></Field>
                  <Field label={text(lang, 'Frais externes non encaissés (EN)', 'External fees not collected (EN)')}><TextArea value={draft.external_fees_note_en} onChange={(v) => set('external_fees_note_en', v)} rows={2} /></Field>
                </div>
              </div>
              <div className="lg:sticky lg:top-24 lg:self-start">
                <PricingPreview draft={draft} lang={lang} />
              </div>
            </div>
          )}

          <FormActions lang={lang} dirty={dirty} saving={saving} onReset={reset} onDelete={service ? remove : null} />
        </form>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Requirement fields editor
// ---------------------------------------------------------------------------

function optionsToText(options) {
  return (options || [])
    .map((o) => {
      const parts = [o.value, o.label_fr, o.label_en || o.label_fr]
      if (Number(o.surcharge_xaf) > 0 || o.surcharge_group) parts.push(String(Number(o.surcharge_xaf) || 0))
      if (o.surcharge_group) parts.push(o.surcharge_group)
      return parts.join(' | ')
    })
    .join('\n')
}

function textToOptions(value) {
  return String(value || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [raw, fr, en, surcharge, group] = line.split('|').map((part) => part.trim())
      const label_fr = fr || raw
      const option = { value: raw.replace(/[^A-Za-z0-9_-]/g, '') || slugify(label_fr), label_fr, label_en: en || label_fr }
      const amount = Math.round(toNum(surcharge))
      if (amount > 0) option.surcharge_xaf = amount
      if (amount > 0 && group) option.surcharge_group = slugify(group)
      return option
    })
}

const emptyRequirement = { key: '', label_fr: '', label_en: '', type: 'short_text', is_required: true, help_text: '', help_text_en: '', accepted_formats: 'pdf, jpg, jpeg, png', max_size_mb: '5', options: '' }

function requirementToDraft(req) {
  return {
    key: str(req.key),
    label_fr: str(req.label_fr),
    label_en: str(req.label_en),
    type: req.type,
    is_required: req.is_required,
    help_text: str(req.help_text),
    help_text_en: str(req.help_text_en),
    accepted_formats: (req.accepted_formats || []).join(', ') || 'pdf, jpg, jpeg, png',
    max_size_mb: str(req.max_size_mb ?? 5),
    options: optionsToText(req.options)
  }
}

function RequirementForm({ initial, onCancel, onSubmit, saving, lang }) {
  const [draft, setDraft] = useState(initial)
  const set = (field, value) => setDraft((current) => ({ ...current, [field]: value }))
  const isFile = draft.type.startsWith('file_')
  const isSelect = draft.type === 'select'

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); onSubmit(draft) }}
      className="space-y-3 rounded-xl border border-oasis-blue/30 bg-oasis-blue-light/30 p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={text(lang, 'Libellé (FR)', 'Label (FR)')}><TextInput value={draft.label_fr} onChange={(v) => set('label_fr', v)} required /></Field>
        <Field label={text(lang, 'Libellé (EN)', 'Label (EN)')}><TextInput value={draft.label_en} onChange={(v) => set('label_en', v)} required /></Field>
        <Field label={text(lang, 'Type de champ', 'Field type')}>
          <select className="input" value={draft.type} onChange={(e) => set('type', e.target.value)}>
            {REQUIREMENT_TYPES.map((type) => <option key={type.value} value={type.value}>{lang === 'en' ? type.labelEn : type.label}</option>)}
          </select>
        </Field>
        <Field label={text(lang, 'Clé technique', 'Technical key')} hint={text(lang, 'Unique dans ce service (ex. : birth_date).', 'Unique within this service (e.g. birth_date).')}>
          <TextInput value={draft.key} onChange={(v) => set('key', v)} placeholder={slugify(draft.label_en).replace(/-/g, '_')} />
        </Field>
        <Field label={text(lang, 'Aide (FR)', 'Help (FR)')}><TextInput value={draft.help_text} onChange={(v) => set('help_text', v)} /></Field>
        <Field label={text(lang, 'Aide (EN)', 'Help (EN)')}><TextInput value={draft.help_text_en} onChange={(v) => set('help_text_en', v)} /></Field>
        {isFile && (
          <>
            <Field label={text(lang, 'Formats acceptés', 'Accepted formats')} hint="pdf, jpg, jpeg, png…"><TextInput value={draft.accepted_formats} onChange={(v) => set('accepted_formats', v)} /></Field>
            <Field label={text(lang, 'Taille max (Mo)', 'Max size (MB)')}><NumberInput min="1" max="20" value={draft.max_size_mb} onChange={(v) => set('max_size_mb', v)} /></Field>
          </>
        )}
        {isSelect && (
          <Field
            label={text(lang, 'Choix proposés', 'Choices')}
            hint={text(lang, 'Un choix par ligne : valeur | Libellé FR | Label EN | supplément FCFA (facultatif) | groupe (facultatif, un seul supplément par groupe)', 'One choice per line: value | French label | English label | surcharge FCFA (optional) | group (optional, one surcharge per group)')}
            className="sm:col-span-2"
          >
            <TextArea value={draft.options} onChange={(v) => set('options', v)} rows={5} placeholder={'emploi | Emploi | Employment\netudes | Études | Studies'} />
          </Field>
        )}
      </div>
      <Toggle checked={draft.is_required} onChange={(v) => set('is_required', v)} label={text(lang, 'Champ obligatoire', 'Required field')} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn-outline !px-3 !py-2 text-sm">{text(lang, 'Annuler', 'Cancel')}</button>
        <button disabled={saving} className="btn-primary !px-4 !py-2 text-sm">{saving && <Spinner className="h-4 w-4" />}{text(lang, 'Enregistrer le champ', 'Save field')}</button>
      </div>
    </form>
  )
}

function RequirementsEditor({ service, lang, toast }) {
  const [requirements, setRequirements] = useState([])
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(null) // requirement id | 'new' | null
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('service_requirements').select('*').eq('service_id', service.id).order('sort_order')
    if (error) toast.error(text(lang, 'Impossible de charger les champs.', 'Could not load fields.'))
    setRequirements(data || [])
    setLoading(false)
  }, [service.id, lang, toast])

  useEffect(() => { setLoading(true); setEditing(null); load() }, [load])

  async function submit(draft, existing) {
    if (!draft.label_fr.trim() || !draft.label_en.trim()) {
      toast.error(text(lang, 'Libellés FR et EN obligatoires.', 'French and English labels are required.'))
      return
    }
    const options = draft.type === 'select' ? textToOptions(draft.options) : null
    if (draft.type === 'select' && options.length < 2) {
      toast.error(text(lang, 'Une liste de choix doit proposer au moins 2 options.', 'A choice list needs at least 2 options.'))
      return
    }
    const isFile = draft.type.startsWith('file_')
    const payload = {
      service_id: service.id,
      key: (draft.key.trim() || slugify(draft.label_en)).replace(/-/g, '_').slice(0, 60),
      label_fr: draft.label_fr.trim(),
      label_en: draft.label_en.trim(),
      type: draft.type,
      is_required: draft.is_required,
      help_text: draft.help_text.trim() || null,
      help_text_en: draft.help_text_en.trim() || null,
      accepted_formats: isFile ? draft.accepted_formats.split(',').map((f) => f.trim().toLowerCase().replace(/^\./, '')).filter(Boolean) : null,
      max_size_mb: isFile ? Math.min(20, Math.max(1, Math.round(toNum(draft.max_size_mb, 5)))) : null,
      options,
      ...(existing ? {} : { sort_order: requirements.length ? Math.max(...requirements.map((r) => r.sort_order ?? 0)) + 1 : 0 })
    }
    setSaving(true)
    const { error } = existing
      ? await supabase.from('service_requirements').update(payload).eq('id', existing.id)
      : await supabase.from('service_requirements').insert(payload)
    setSaving(false)
    if (error) {
      console.error(error)
      toast.error(dbErrorMessage(error, lang, text(lang, 'Enregistrement du champ impossible.', 'Could not save the field.')))
      return
    }
    toast.success(text(lang, 'Champ enregistré.', 'Field saved.'))
    setEditing(null)
    load()
  }

  async function remove(req) {
    if (!window.confirm(text(lang, `Supprimer le champ « ${req.label_fr} » ?`, `Delete field "${req.label_fr}"?`))) return
    const { error } = await supabase.from('service_requirements').delete().eq('id', req.id)
    if (error) {
      toast.error(error.code === '23503'
        ? text(lang, 'Des fichiers clients sont liés à ce champ : rendez-le facultatif plutôt que de le supprimer.', 'Customer files are linked to this field: make it optional instead of deleting it.')
        : text(lang, 'Suppression impossible.', 'Could not delete.'))
      return
    }
    load()
  }

  // Swap positions with the neighbour, renumbering the list so ties disappear.
  async function move(index, direction) {
    const target = index + direction
    if (target < 0 || target >= requirements.length) return
    const reordered = [...requirements]
    const [moved] = reordered.splice(index, 1)
    reordered.splice(target, 0, moved)
    setRequirements(reordered)
    const updates = reordered
      .map((req, position) => ({ req, position }))
      .filter(({ req, position }) => req.sort_order !== position)
      .map(({ req, position }) => supabase.from('service_requirements').update({ sort_order: position }).eq('id', req.id))
    const results = await Promise.all(updates)
    if (results.some((r) => r.error)) toast.error(text(lang, 'Réorganisation incomplète, rechargez.', 'Reordering incomplete, reload.'))
    load()
  }

  if (loading) return <PageLoader />

  const typeLabel = (type) => {
    const found = REQUIREMENT_TYPES.find((t) => t.value === type)
    return found ? (lang === 'en' ? found.labelEn : found.label) : type
  }

  return (
    <div className="mt-4 space-y-3">
      <p className="text-sm text-slate-600">
        {text(lang, 'Champs que le client remplit pour ce service, dans cet ordre. Les champs obligatoires sont vérifiés côté serveur à la commande.', 'Fields the customer fills in for this service, in this order. Required fields are checked server-side at checkout.')}
      </p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {requirements.map((req, index) => (
          <li key={req.id} className="p-3">
            {editing === req.id ? (
              <RequirementForm initial={requirementToDraft(req)} onCancel={() => setEditing(null)} onSubmit={(draft) => submit(draft, req)} saving={saving} lang={lang} />
            ) : (
              <div className="flex items-center gap-3">
                <div className="flex flex-col">
                  <button type="button" onClick={() => move(index, -1)} disabled={index === 0} className="px-1 text-xs text-slate-400 hover:text-oasis-blue disabled:opacity-30" aria-label={text(lang, 'Monter', 'Move up')}>▲</button>
                  <button type="button" onClick={() => move(index, 1)} disabled={index === requirements.length - 1} className="px-1 text-xs text-slate-400 hover:text-oasis-blue disabled:opacity-30" aria-label={text(lang, 'Descendre', 'Move down')}>▼</button>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-800">
                    {req.label_fr}
                    {req.is_required && <span className="text-red-500"> *</span>}
                  </div>
                  <div className="text-xs text-slate-500">
                    {typeLabel(req.type)}
                    {req.type === 'select' && ` · ${(req.options || []).length} ${text(lang, 'choix', 'choices')}`}
                    {req.key && <span className="font-mono"> · {req.key}</span>}
                  </div>
                </div>
                <button type="button" onClick={() => setEditing(req.id)} className="text-sm font-semibold text-oasis-blue">{text(lang, 'Modifier', 'Edit')}</button>
                <button type="button" onClick={() => remove(req)} className="text-sm text-red-500">{text(lang, 'Supprimer', 'Delete')}</button>
              </div>
            )}
          </li>
        ))}
        {requirements.length === 0 && <li className="p-4 text-center text-sm text-slate-400">{text(lang, 'Aucun champ : le client ne joindra aucune information.', 'No fields: the customer will provide no information.')}</li>}
      </ul>
      {editing === 'new' ? (
        <RequirementForm initial={emptyRequirement} onCancel={() => setEditing(null)} onSubmit={(draft) => submit(draft, null)} saving={saving} lang={lang} />
      ) : (
        <button type="button" onClick={() => setEditing('new')} className="btn-outline !py-2 text-sm">+ {text(lang, 'Ajouter un champ', 'Add a field')}</button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page: tree + editor
// ---------------------------------------------------------------------------

export default function CatalogManager() {
  const { lang } = useLang()
  const toast = useToast()
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [selection, setSelection] = useState(null) // { type, id?, parentId? }
  const [expanded, setExpanded] = useState(() => new Set())
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('categories')
      .select('*, service_sections(*, services(*))')
      .order('sort_order')
    if (error) {
      console.error(error)
      toast.error(text(lang, 'Impossible de charger le catalogue.', 'Could not load the catalogue.'))
    }
    setCategories((data || []).map((category) => ({
      ...category,
      service_sections: sortBy(category.service_sections).map((section) => ({ ...section, services: sortBy(section.services) }))
    })))
    setLoading(false)
  }, [lang, toast])

  useEffect(() => { load() }, [load])

  const allSections = useMemo(() => categories.flatMap((c) => c.service_sections.map((s) => ({ ...s, categoryName: c.name_fr }))), [categories])
  const allServices = useMemo(() => allSections.flatMap((s) => s.services), [allSections])

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return categories
    return categories
      .map((category) => ({
        ...category,
        service_sections: category.service_sections
          .map((section) => ({ ...section, services: section.services.filter((sv) => `${sv.name_fr} ${sv.name_en} ${sv.slug}`.toLowerCase().includes(q)) }))
          .filter((section) => section.services.length > 0 || section.name_fr.toLowerCase().includes(q))
      }))
      .filter((category) => category.service_sections.length > 0 || category.name_fr.toLowerCase().includes(q))
  }, [categories, search])

  function toggle(id) {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function afterSave(next) {
    setSelection(next)
    if (next.type === 'section') {
      const section = allSections.find((s) => s.id === next.id)
      if (section) setExpanded((current) => new Set(current).add(section.category_id))
    }
    load()
  }

  function afterDelete() {
    setSelection(null)
    load()
  }

  const selectedCategory = selection?.type === 'category' ? categories.find((c) => c.id === selection.id) : null
  const selectedSection = selection?.type === 'section' ? allSections.find((s) => s.id === selection.id) : null
  const selectedService = selection?.type === 'service' ? allServices.find((s) => s.id === selection.id) : null
  const isSelected = (type, id) => selection?.type === type && selection?.id === id
  const searching = search.trim().length > 0

  const stats = useMemo(() => ({
    active: allServices.filter((s) => s.is_active).length,
    total: allServices.length,
    quote: allServices.filter((s) => s.is_active && s.pricing_mode === 'quote').length
  }), [allServices])

  if (loading) return <PageLoader />

  let editor = (
    <div className="flex h-full min-h-[16rem] flex-col items-center justify-center text-center text-sm text-slate-500">
      <p className="text-base font-semibold text-slate-700">{text(lang, 'Sélectionnez un élément à modifier', 'Select an item to edit')}</p>
      <p className="mt-1 max-w-sm">{text(lang, 'Catégories → sections → services. Chaque service définit son tarif, ses délais et les champs remplis par le client.', 'Categories → sections → services. Each service defines its price, timeline and the fields the customer fills in.')}</p>
    </div>
  )
  if (selection?.type === 'category' || selection?.type === 'new-category') {
    editor = <CategoryEditor key={selection.id || 'new'} category={selectedCategory} nextSort={categories.length} onSaved={afterSave} onDeleted={afterDelete} lang={lang} toast={toast} />
  } else if (selection?.type === 'section' || selection?.type === 'new-section') {
    const parent = categories.find((c) => c.id === (selectedSection?.category_id || selection.parentId))
    editor = <SectionEditor key={selection.id || `new-${selection.parentId}`} section={selectedSection} categoryId={selection.parentId} categories={categories} nextSort={parent?.service_sections.length || 0} onSaved={afterSave} onDeleted={afterDelete} lang={lang} toast={toast} />
  } else if (selection?.type === 'service' || selection?.type === 'new-service') {
    const parent = allSections.find((s) => s.id === (selectedService?.section_id || selection.parentId))
    editor = <ServiceEditor key={selection.id || `new-${selection.parentId}`} service={selectedService} sectionId={selection.parentId} sections={allSections} allServices={allServices} nextSort={parent?.services.length || 0} onSaved={afterSave} onDeleted={afterDelete} lang={lang} toast={toast} />
  }

  const treeButton = (active, inactive) =>
    `flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition ${active ? 'bg-oasis-blue text-white' : 'hover:bg-slate-100'} ${inactive && !active ? 'text-slate-400' : ''}`

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{text(lang, 'Services & tarifs', 'Services & pricing')}</h1>
          <p className="text-sm text-slate-500">
            {text(lang, `${stats.active} services actifs sur ${stats.total} · ${stats.quote} sur devis`, `${stats.active} active services of ${stats.total} · ${stats.quote} on quote`)}
          </p>
        </div>
        <button type="button" onClick={() => setSelection({ type: 'new-category' })} className="btn-primary !py-2 text-sm">+ {text(lang, 'Catégorie', 'Category')}</button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[19rem_1fr]">
        <aside className="rounded-2xl border border-slate-200 bg-white p-3 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto">
          <input
            type="search"
            className="input mb-3 !py-2 text-sm"
            placeholder={text(lang, 'Rechercher un service…', 'Search a service…')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ul className="space-y-1">
            {filteredCategories.map((category) => {
              const open = searching || expanded.has(category.id)
              return (
                <li key={category.id}>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => toggle(category.id)} className="w-5 shrink-0 text-xs text-slate-400" aria-label={open ? text(lang, 'Replier', 'Collapse') : text(lang, 'Déplier', 'Expand')}>{open ? '▾' : '▸'}</button>
                    <button type="button" onClick={() => { setSelection({ type: 'category', id: category.id }); setExpanded((c) => new Set(c).add(category.id)) }} className={treeButton(isSelected('category', category.id), !category.is_active)}>
                      <span aria-hidden="true">{category.icon}</span>
                      <span className="truncate font-semibold">{category.name_fr}</span>
                    </button>
                  </div>
                  {open && (
                    <ul className="ml-5 mt-1 space-y-0.5 border-l border-slate-100 pl-2">
                      {category.service_sections.map((section) => (
                        <li key={section.id}>
                          <button type="button" onClick={() => setSelection({ type: 'section', id: section.id })} className={treeButton(isSelected('section', section.id), section.is_active === false)}>
                            <span className="truncate text-xs font-bold uppercase tracking-wide">{section.name_fr}</span>
                          </button>
                          <ul className="ml-2 space-y-0.5">
                            {section.services.map((service) => (
                              <li key={service.id}>
                                <button type="button" onClick={() => setSelection({ type: 'service', id: service.id })} className={treeButton(isSelected('service', service.id), !service.is_active)}>
                                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${service.is_active ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-hidden="true" />
                                  <span className="truncate">{service.name_fr}</span>
                                  {service.pricing_mode === 'quote' && <span className="ml-auto shrink-0 text-[10px] font-bold uppercase opacity-70">{text(lang, 'devis', 'quote')}</span>}
                                </button>
                              </li>
                            ))}
                            <li>
                              <button type="button" onClick={() => setSelection({ type: 'new-service', parentId: section.id })} className="px-2 py-1 text-xs font-semibold text-oasis-blue hover:underline">
                                + {text(lang, 'Service', 'Service')}
                              </button>
                            </li>
                          </ul>
                        </li>
                      ))}
                      <li>
                        <button type="button" onClick={() => setSelection({ type: 'new-section', parentId: category.id })} className="px-2 py-1 text-xs font-semibold text-oasis-blue hover:underline">
                          + {text(lang, 'Section', 'Section')}
                        </button>
                      </li>
                    </ul>
                  )}
                </li>
              )
            })}
            {filteredCategories.length === 0 && <li className="p-3 text-center text-sm text-slate-400">{text(lang, 'Aucun résultat.', 'No results.')}</li>}
          </ul>
        </aside>

        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5">
          {editor}
        </section>
      </div>
    </div>
  )
}
