export type ImportStatus = 'worked' | 'needs_attention' | 'on_target' | 'too_early'
export type ImportMeasure = { id: string; code: string; comparison: string; valueA: string | null; valueB: string | null; checkins: { on: string; value: string }[]; metricKind: string; detail: string | null; unit: string | null }
export type ImportRow = { code: string; measureId: string | null; date: string; value: string; outcome: 'new' | 'replaces' | 'same' | 'skipped'; reason: string | null; previous: string | null }
export type ImportSuggestion = { measureId: string; code: string; status: ImportStatus; value: string; day: number }
export const MAX_ROWS: number
export function codeText(n: number): string
export function parseCsv(text: string): string[][]
export function daysBetween(from: string, to: string): number
export function numberIn(v: string | null | undefined): number | null
export function meetsTarget(measure: Pick<ImportMeasure, 'comparison' | 'valueA' | 'valueB'>, value: string): boolean | null
export function suggestedStatus(measure: Pick<ImportMeasure, 'comparison' | 'valueA' | 'valueB'>, value: string, day: number): ImportStatus | null
export function planImport(csv: string, measures: ImportMeasure[], goOn: string, today: string): { error: string; rows?: undefined; suggestions?: undefined } | { error?: undefined; rows: ImportRow[]; suggestions: ImportSuggestion[] }
export function planRows(rows: { code: string; date: string; value: string }[], measures: ImportMeasure[], goOn: string, today: string, options?: { unchanged?: boolean }): { error?: undefined; rows: ImportRow[]; suggestions: ImportSuggestion[] }
export function templateCsv(measures: ImportMeasure[]): string
