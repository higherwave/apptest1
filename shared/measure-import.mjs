// Importing readings from a file or a warehouse view: a source only has to supply measure, date, value. Pure, used by the server to plan an import
// and by the app to write the template, so both agree on the columns and the codes.
import { sentenceText } from './measure.mjs'

export const MAX_ROWS = 1000
export const codeText = (n) => `M-${n}`

// A small CSV reader: quoted fields, doubled quotes, commas and line breaks inside quotes, CRLF, and the byte-order mark spreadsheets add.
export function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  const s = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === '') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += c
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows
}

const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v
export const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

// The number a value or target starts with ("48%", "8 a month", "$1,200"); null when it does not start with one.
export function numberIn(v) {
  const m = /^\s*[$€£]?\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?![\d.,]*\d)/.exec(String(v ?? ''))
  return m ? Number(m[1].replaceAll(',', '')) : null
}

/** Whether a value meets the measure's target; null when it cannot be told (a "change by" measure, or words where a number is needed). */
export function meetsTarget(measure, value) {
  const v = numberIn(value)
  const a = numberIn(measure.valueA)
  if (v === null || a === null) return null
  if (measure.comparison === 'reach') return v >= a
  if (measure.comparison === 'above') return v > a
  if (measure.comparison === 'below') return v < a
  if (measure.comparison === 'between') {
    const b = numberIn(measure.valueB)
    return b === null ? null : v >= Math.min(a, b) && v <= Math.max(a, b)
  }
  return null
}

/**
 * The status a reading suggests, by the days since the go. Success is never called early: before day 30 it is too early; from day 30 a met target is "on target";
 * only from day 90 is it "worked", and a missed one "needs attention". Null when the value cannot be compared.
 */
export function suggestedStatus(measure, value, day) {
  const met = meetsTarget(measure, value)
  if (met === null) return null
  if (day < 30) return 'too_early'
  if (day < 90) return met ? 'on_target' : 'too_early'
  return met ? 'worked' : 'needs_attention'
}

/**
 * What an import of this file would do: each row as new, replacing a reading of the same day, or skipped with the reason; and for each measure whose newest reading would
 * come from the file, the suggested status. Returns { error } when the file cannot be used at all.
 */
export function planImport(csv, measures, goOn, today) {
  const table = parseCsv(csv).filter((r) => r.some((c) => c.trim() !== ''))
  if (!table.length) return { error: 'The file is empty.' }
  const head = table[0].map((h) => h.trim().toLowerCase())
  const at = { measure: head.indexOf('measure'), date: head.indexOf('date'), value: head.indexOf('value') }
  const missing = Object.keys(at).filter((k) => at[k] < 0)
  if (missing.length) return { error: `The first line must name the columns measure, date and value. Missing: ${missing.join(', ')}.` }
  if (table.length - 1 > MAX_ROWS) return { error: `The file has more than ${MAX_ROWS} rows.` }
  return planRows(table.slice(1).map((r) => ({ code: r[at.measure], date: r[at.date], value: r[at.value] })), measures, goOn, today)
}

/**
 * The same plan for rows from any source ({ code, date, value }). With `unchanged`, a reading already held with the same value is left as it is ('same') instead of
 * replacing itself, which is what a source read again and again wants.
 */
export function planRows(given, measures, goOn, today, { unchanged = false } = {}) {
  const byCode = new Map(measures.map((m) => [m.code.toUpperCase(), m]))
  const rows = given.map((r) => {
    const code = (r.code ?? '').trim()
    const date = (r.date ?? '').trim()
    const value = (r.value ?? '').trim()
    // A template row left blank is not a problem to report.
    if (!date && !value) return null
    const m = byCode.get(code.toUpperCase())
    const reason = !m ? 'Not in this launch' : !isDay(date) ? 'Date not readable' : date < goOn ? 'Before the launch' : date > today ? 'In the future' : !value ? 'No value' : value.length > 200 ? 'Value too long' : null
    const previous = m && !reason ? (m.checkins.find((c) => c.on === date) ?? null) : null
    const outcome = reason ? 'skipped' : !previous ? 'new' : unchanged && previous.value === value ? 'same' : 'replaces'
    return { code: m ? m.code : code.slice(0, 40), measureId: m?.id ?? null, date: date.slice(0, 40), value: value.slice(0, 200), outcome, reason, previous: previous ? previous.value : null }
  }).filter(Boolean)
  // The same measure and day twice in one file: the later line wins.
  const seen = new Set()
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]
    if (row.outcome === 'skipped') continue
    const key = `${row.measureId} ${row.date}`
    if (seen.has(key)) Object.assign(row, { outcome: 'skipped', reason: 'Repeated later in the file', previous: null })
    seen.add(key)
  }
  const suggestions = measures.flatMap((m) => {
    const mine = rows.filter((r) => r.measureId === m.id && (r.outcome === 'new' || r.outcome === 'replaces')).sort((a, b) => a.date.localeCompare(b.date))
    const latest = mine.at(-1)
    if (!latest || (m.checkins.at(-1)?.on ?? '') > latest.date) return []
    const day = daysBetween(goOn, latest.date)
    const status = suggestedStatus(m, latest.value, day)
    return status ? [{ measureId: m.id, code: m.code, status, value: latest.value, day }] : []
  })
  return { rows, suggestions }
}

// A cell that a spreadsheet would read as a formula is prefixed, so opening the template runs nothing.
const cell = (v) => {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}
/** The template: one line per measure with its code and what it means; the person fills in date and value. The extra column is ignored on import. */
export const templateCsv = (measures) => ['measure,date,value,what it means', ...measures.map((m) => [m.code, '', '', sentenceText(m)].map(cell).join(','))].join('\r\n') + '\r\n'
