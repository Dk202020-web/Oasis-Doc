import { text } from '../context/LangContext'

// Mirror of public.price_service_line() (0016_cameroon_equivalence_tariffs.sql) for live
// display. The database recomputes every price at checkout: this is never
// trusted for billing.

const num = (value) => Number(value) || 0

// Owner's CAD conversion rate; change this constant when the rate changes.
export const CAD_TO_XAF = 450

export function cadToXaf(cad) {
  return Math.round(num(cad) * CAD_TO_XAF)
}

export function formatCadWithXaf(cadMin, cadMax) {
  const cad = (value) => Math.round(num(value)).toLocaleString('en-CA')
  const xaf = (value) => cadToXaf(value).toLocaleString('fr-FR')
  const range = (min, max, format) => max == null ? format(min) : `${format(min)}–${format(max)}`
  return `${range(cadMin, cadMax, cad)} CAD (≈ ${range(cadMin, cadMax, xaf)} FCFA)`
}

export function formatXaf(amount) {
  return `${Math.round(num(amount)).toLocaleString('fr-FR')} FCFA`
}

export function isQuoteService(service) {
  return service?.pricing_mode === 'quote'
}

export function isPerUnit(service) {
  return service?.pricing_mode === 'per_unit'
}

export function clampQuantity(service, quantity) {
  if (!isPerUnit(service)) return 1
  const max = Math.max(1, num(service.max_units) || 1)
  const value = Math.floor(num(quantity)) || num(service.included_units) || 1
  return Math.min(Math.max(1, value), max)
}

// Price of one cart line: { needsQuote, total, quantity, express, lines[] }
export function priceServiceLine(service, quantity = 1, express = false) {
  if (!service) return { needsQuote: false, total: 0, quantity: 1, express: false, lines: [] }
  if (isQuoteService(service)) {
    return {
      needsQuote: true,
      total: 0,
      quantity: 1,
      express: false,
      lines: [{ key: 'quote', label_fr: 'Tarif sur devis', label_en: 'Price on quote', amount: 0 }]
    }
  }

  const qty = clampQuantity(service, quantity)
  const included = Math.max(1, num(service.included_units) || 1)
  const extra = Math.max(qty - included, 0)
  const withExpress = Boolean(express) && Boolean(service.express_available)
  const lines = [{ key: 'service', label_fr: 'Frais de service', label_en: 'Service fee', amount: num(service.price_xaf) }]

  if (num(service.commission_xaf) > 0) {
    lines.push({ key: 'commission', label_fr: 'Commission', label_en: 'Commission', amount: num(service.commission_xaf) })
  }
  if (num(service.official_fees_xaf) > 0) {
    lines.push({ key: 'official', label_fr: 'Frais officiels (timbres, droits)', label_en: 'Official fees (stamps, duties)', amount: num(service.official_fees_xaf) })
  }
  const unitTotal = num(service.unit_price_xaf) + num(service.unit_official_fees_xaf)
  if (extra > 0 && unitTotal > 0) {
    lines.push({
      key: 'units',
      label_fr: `${extra} × ${service.unit_label_fr || 'unité'} supplémentaire`,
      label_en: `${extra} × additional ${service.unit_label_en || 'unit'}`,
      amount: extra * unitTotal
    })
  }
  if (withExpress && num(service.express_fee_xaf) > 0) {
    lines.push({ key: 'express', label_fr: 'Traitement express', label_en: 'Express processing', amount: num(service.express_fee_xaf) })
  }

  return {
    needsQuote: false,
    total: lines.reduce((sum, line) => sum + line.amount, 0),
    quantity: qty,
    express: withExpress,
    lines
  }
}

// Mirror of public.option_surcharges(): surcharges carried by the chosen
// options of select fields. Options sharing a surcharge_group are charged
// once, at the highest amount.
export function optionSurcharges(requirements, values) {
  const best = {}
  for (const req of requirements || []) {
    if (req.type !== 'select') continue
    const option = (req.options || []).find((o) => o.value === values?.[req.id])
    const amount = num(option?.surcharge_xaf)
    if (!option || amount <= 0) continue
    const group = option.surcharge_group || req.id
    if (!best[group] || best[group].amount < amount) {
      best[group] = {
        key: `option-${group}`,
        label_fr: `Supplément : ${option.label_fr}`,
        label_en: `Surcharge: ${option.label_en || option.label_fr}`,
        amount
      }
    }
  }
  const lines = Object.values(best).sort((a, b) => b.amount - a.amount)
  return { total: lines.reduce((sum, line) => sum + line.amount, 0), lines }
}

// Adds option surcharges to a line price (not for "on quote" services).
export function withSurcharges(price, surcharge) {
  if (!price || price.needsQuote || !surcharge?.total) return price
  return { ...price, total: price.total + surcharge.total, lines: [...price.lines, ...surcharge.lines] }
}

// "From" price shown on catalogue cards.
export function startingPrice(service) {
  if (isQuoteService(service)) return null
  return num(service.price_xaf) + num(service.commission_xaf) + num(service.official_fees_xaf)
}

export function startingPriceLabel(service, lang) {
  const price = startingPrice(service)
  if (price === null) return text(lang, 'Sur devis', 'On quote')
  // With a fixed commission the first unit costs more than the next ones, so
  // "X / document" would misstate the price.
  if (isPerUnit(service) && num(service.commission_xaf) > 0) {
    return text(lang, `Dès ${formatXaf(price)}`, `From ${formatXaf(price)}`)
  }
  if (isPerUnit(service) && num(service.max_units) > 1) {
    return text(lang, `À partir de ${formatXaf(price)} / ${service.unit_label_fr || 'unité'}`, `From ${formatXaf(price)} / ${service.unit_label_en || 'unit'}`)
  }
  return isPerUnit(service)
    ? text(lang, `${formatXaf(price)} / ${service.unit_label_fr || 'unité'}`, `${formatXaf(price)} / ${service.unit_label_en || 'unit'}`)
    : formatXaf(price)
}

export function unitLabel(service, lang, count = 2) {
  const label = lang === 'en' ? service?.unit_label_en || 'unit' : service?.unit_label_fr || 'unité'
  if (count <= 1) return label
  // Simple plural for the catalogue's units (page, copie, document, diplôme, voyageur…)
  return /s$|x$/.test(label) ? label : `${label}s`
}

export function processingLabel(service, lang, express = false) {
  if (express && service?.express_available && service?.express_days_max) {
    const days = service.express_days_max
    return text(lang, `${days} jour${days > 1 ? 's' : ''} ouvré${days > 1 ? 's' : ''} max (express)`, `${days} business day${days > 1 ? 's' : ''} max (express)`)
  }
  const min = service?.processing_days_min
  const max = service?.processing_days_max
  if (min == null && max == null) return text(lang, 'Délai communiqué avec le devis', 'Timeline given with the quote')
  // Long procedures read better in months (60–180 days → "2 à 6 mois").
  const toMonths = (value) => `${Math.max(1, Math.round(value / 30))}`
  if ((max ?? min) >= 45) {
    const a = toMonths(min ?? max)
    const b = toMonths(max ?? min)
    return text(lang, a === b ? `environ ${b} mois` : `${a} à ${b} mois`, a === b ? `about ${b} months` : `${a}–${b} months`)
  }
  if (min != null && max != null && min !== max) return text(lang, `${min} à ${max} jours ouvrés`, `${min}–${max} business days`)
  const days = max ?? min
  return text(lang, `${days} jour${days > 1 ? 's' : ''} ouvré${days > 1 ? 's' : ''}`, `${days} business day${days > 1 ? 's' : ''}`)
}

export function lineLabel(line, lang) {
  return lang === 'en' ? line.label_en || line.label_fr : line.label_fr || line.label_en
}

// Readable links (/service/casier-judiciaire-b3) with an id fallback for
// services created without a slug.
export function serviceUrl(service) {
  return `/service/${service?.slug || service?.id}`
}
