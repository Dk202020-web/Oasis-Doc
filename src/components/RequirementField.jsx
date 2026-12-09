import { useId, useState } from 'react'
import { useLang, pick, text } from '../context/LangContext'
import { acceptAttribute, acceptedFormats, formatBytes, maxSizeMb, validateFiles } from '../lib/fileRules'
import { formatXaf } from '../lib/pricing'
import InstitutionPicker from './InstitutionPicker'

// Requirement "type" values, matching the service_requirements.type
// check constraint (0010_pricing_engine.sql):
//   short_text | long_text | date | number | select | institution | file_image | file_pdf | file_multi
// select      -> one of requirement.options [{ value, label_fr, label_en, surcharge_xaf?, surcharge_group? }]
// institution -> searchable university / faculty list, free text allowed
// file_image  -> single image upload
// file_pdf    -> single document upload
// file_multi  -> several files, any of the accepted_formats

const fileInputClass =
  'block w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-oasis-blue file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white file:transition hover:file:bg-oasis-blue-dark'

export function requirementHelp(requirement, lang) {
  return lang === 'en' ? requirement.help_text_en || requirement.help_text : requirement.help_text || requirement.help_text_en
}

export function optionLabel(requirement, value, lang) {
  const option = (requirement?.options || []).find((o) => o.value === value)
  if (!option) return value
  return lang === 'en' ? option.label_en || option.label_fr : option.label_fr || option.label_en
}

export default function RequirementField({ requirement, value, onChange, invalid = false, required = requirement.is_required }) {
  const { lang } = useLang()
  const inputId = useId()
  const [fileError, setFileError] = useState('')
  const label = pick(requirement, 'label', lang)
  const baseHelp = requirementHelp(requirement, lang)
  const help = requirement.key === 'create_account_for_me' && value === 'yes'
    ? text(lang, 'Parfait : nous créons votre compte pour vous et vous informons de chaque étape.', 'Great: we will create your account and keep you informed at every step.')
    : baseHelp

  function handleFiles(e) {
    const picked = Array.from(e.target.files || [])
    const error = validateFiles(requirement, picked, lang)
    if (error) {
      setFileError(error)
      e.target.value = ''
      onChange(requirement.type === 'file_multi' ? [] : null)
      return
    }
    setFileError('')
    onChange(requirement.type === 'file_multi' ? picked : picked[0] || null)
  }

  const selectedFiles = Array.isArray(value) ? value : value instanceof File ? [value] : []

  let control
  switch (requirement.type) {
    case 'long_text':
      control = (
        <textarea
          id={inputId}
          className="input min-h-[6rem]"
          rows={3}
          maxLength={5000}
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )
      break
    case 'date':
      control = (
        <input
          id={inputId}
          type="date"
          className="input"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )
      break
    case 'number':
      control = (
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          min="0"
          max="999999"
          step="1"
          className="input sm:max-w-[10rem]"
          value={value || ''}
          onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
        />
      )
      break
    case 'select':
      control = (
        <select id={inputId} className="input" value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">{text(lang, '— Sélectionnez —', '— Select —')}</option>
          {(requirement.options || []).map((option) => (
            <option key={option.value} value={option.value}>
              {lang === 'en' ? option.label_en || option.label_fr : option.label_fr || option.label_en}
              {Number(option.surcharge_xaf) > 0 ? ` (+${formatXaf(option.surcharge_xaf)})` : ''}
            </option>
          ))}
        </select>
      )
      break
    case 'institution':
      control = <InstitutionPicker id={inputId} value={value} onChange={onChange} />
      break
    case 'file_image':
    case 'file_pdf':
    case 'file_multi':
      control = (
        <div>
          <input
            id={inputId}
            type="file"
            multiple={requirement.type === 'file_multi'}
            accept={acceptAttribute(requirement)}
            className={fileInputClass}
            onChange={handleFiles}
          />
          {selectedFiles.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-slate-600">
              {selectedFiles.map((file) => (
                <li key={`${file.name}-${file.size}`} className="flex items-center gap-2">
                  <span aria-hidden="true">📎</span>
                  <span className="min-w-0 flex-1 truncate">{file.name}</span>
                  <span className="shrink-0 text-slate-400">{formatBytes(file.size)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-slate-500">
            {text(lang, 'Formats', 'Formats')} : {acceptedFormats(requirement).join(', ').toUpperCase()} · Max : {maxSizeMb(requirement)} MB
            {requirement.type === 'file_multi' && ` · ${text(lang, 'plusieurs fichiers possibles', 'several files allowed')}`}
          </p>
          {fileError && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{fileError}</p>}
        </div>
      )
      break
    case 'short_text':
    default:
      control = (
        <input
          id={inputId}
          type="text"
          className="input"
          maxLength={500}
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )
  }

  return (
    <div
      className={`rounded-2xl border p-4 transition-colors focus-within:bg-white ${invalid ? 'border-red-300 bg-red-50/40 focus-within:border-red-400' : 'border-slate-200 bg-[#F7F9F7] focus-within:border-oasis-green/50'}`}
      data-requirement-id={requirement.id}
    >
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <label className="label !mb-0 !font-semibold !text-slate-800" htmlFor={inputId}>
          {label}
          {required && <span className="text-red-500"> *</span>}
        </label>
        {!required && (
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            {text(lang, 'Facultatif', 'Optional')}
          </span>
        )}
      </div>
      {help && <p className="mb-2 line-clamp-2 text-xs text-slate-500" title={help}>{help}</p>}
      {control}
    </div>
  )
}

export const REQUIREMENT_TYPES = [
  { value: 'short_text', label: 'Texte court', labelEn: 'Short text' },
  { value: 'long_text', label: 'Texte long', labelEn: 'Long text' },
  { value: 'date', label: 'Date', labelEn: 'Date' },
  { value: 'number', label: 'Nombre', labelEn: 'Number' },
  { value: 'select', label: 'Liste de choix', labelEn: 'Choice list' },
  { value: 'institution', label: 'Établissement (liste des universités)', labelEn: 'Institution (university list)' },
  { value: 'file_image', label: 'Image', labelEn: 'Image' },
  { value: 'file_pdf', label: 'Fichier unique', labelEn: 'Single file' },
  { value: 'file_multi', label: 'Fichiers multiples', labelEn: 'Multiple files' }
]
