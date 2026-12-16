// Current work, slice 4: the words for what the personal-data scan and the rendered check found on a version.
type Flag = { kind: string; path: string; count: number }
const WORDS: Record<string, [string, string]> = { email: ['email address', 'email addresses'], phone: ['phone number', 'phone numbers'], 'card-number': ['card number', 'card numbers'], secret: ['key or secret', 'keys or secrets'] }

/** One line per finding of the scan, for example "2 email addresses in index.html". */
export function flagLines(flags: Flag[] | null): string[] {
  return (flags ?? []).map((f) => {
    const [one, many] = WORDS[f.kind] ?? [f.kind, f.kind]
    return `${f.count} ${f.count === 1 ? one : many} in ${f.path}`
  })
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** A check's totals in a few words, for example "Score 80, 1 error, 2 warnings". */
export function checkLine(check: { score: number; errors: number; warnings: number } | null): string {
  if (!check) return 'Not checked'
  return `Score ${check.score}, ${plural(check.errors, 'error')}, ${plural(check.warnings, 'warning')}`
}
