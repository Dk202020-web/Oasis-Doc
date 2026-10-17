// First sentence of a description, used as a one-line summary; the full
// text stays available in the service details.
export function firstSentence(value, max = 120) {
  const str = String(value || '').trim()
  if (!str) return ''
  const match = /^(.+?[.!?])(\s|$)/.exec(str)
  const sentence = match ? match[1] : str
  if (sentence.length <= max) return sentence
  return `${sentence.slice(0, max).replace(/\s+\S*$/, '')}…`
}

// True when the full text says more than its first sentence.
export function hasMore(value) {
  const str = String(value || '').trim()
  return str.length > firstSentence(str, Infinity).length
}
