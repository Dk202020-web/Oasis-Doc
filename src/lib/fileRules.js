import { text } from '../context/LangContext'

// Mirrors the checks in submit_order() (0008_security_hardening.sql) so
// customers learn about a bad file when they pick it, not at checkout.
const DEFAULT_FORMATS = ['pdf', 'jpg', 'png']

function normalizeFormat(format) {
  const clean = String(format || '').trim().toLowerCase().replace(/^\./, '')
  return clean === 'jpeg' ? 'jpg' : clean
}

export function acceptedFormats(requirement) {
  const formats = (requirement?.accepted_formats || []).map(normalizeFormat).filter(Boolean)
  return formats.length > 0 ? [...new Set(formats)] : DEFAULT_FORMATS
}

export function maxSizeMb(requirement) {
  return Number(requirement?.max_size_mb) || 5
}

// Value for <input accept>: ".pdf,.jpg,.jpeg,.png"
export function acceptAttribute(requirement) {
  return acceptedFormats(requirement)
    .flatMap((format) => (format === 'jpg' ? ['.jpg', '.jpeg'] : [`.${format}`]))
    .join(',')
}

export function fileExtension(name) {
  const match = /\.([A-Za-z0-9]+)$/.exec(String(name || ''))
  return match ? normalizeFormat(match[1]) : ''
}

export function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// Returns an error message for the first invalid file, or '' when all pass.
export function validateFiles(requirement, files, lang) {
  const formats = acceptedFormats(requirement)
  const limit = maxSizeMb(requirement)
  for (const file of files) {
    if (!formats.includes(fileExtension(file.name))) {
      return text(
        lang,
        `« ${file.name} » : format non accepté. Formats autorisés : ${formats.join(', ').toUpperCase()}.`,
        `"${file.name}": format not accepted. Allowed formats: ${formats.join(', ').toUpperCase()}.`
      )
    }
    if (file.size > limit * 1024 * 1024) {
      return text(
        lang,
        `« ${file.name} » est trop volumineux (${formatBytes(file.size)}). Maximum : ${limit} MB.`,
        `"${file.name}" is too large (${formatBytes(file.size)}). Maximum: ${limit} MB.`
      )
    }
    if (file.size === 0) {
      return text(lang, `« ${file.name} » est vide.`, `"${file.name}" is empty.`)
    }
  }
  return ''
}
