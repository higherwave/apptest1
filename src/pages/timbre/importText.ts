// Words the Sources page and the import wizard share.

/** The design system an import was recognised as, in a sentence. */
export const SYSTEM_NAME = (system: string | null) => (system === 'carbon' ? 'Clean Carbon' : system === 'shadcn' ? 'Tailwind + shadcn/ui' : 'Your design system')

/** A date as people read it ("Dec 9, 2026"). */
export const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

/** How an imported token's value was found, in words. */
export function howFound(how: string, from: string | null): string {
  if (how === 'found') return `Found in ${from}`
  if (how === 'mapped') return `Mapped to ${from}`
  if (how === 'set') return 'Set when importing'
  if (how === 'derived') return `Follows ${from}`
  return 'Not in your files: the core value'
}

/** The command that writes the import file, for each kind of system. */
export const COMMANDS = {
  carbon: 'npx design-rules import --tokens src/theme.scss --set radius=0 --package @carbon/react',
  shadcn: 'npx design-rules import --tokens src/styles/tokens.css --folder src/components/ui --import-base @/components/ui',
  dtcg: 'npx design-rules import --tokens tokens/design-tokens.json --package @your-company/ui',
}

/** What the contrast check on the Tokens step is for: text, field borders, checked controls and the focus ring, each against the colour next to it. */
export function contrastNote(system: string | null, failing: boolean): string {
  const why = 'Harmonic checks every pair before a version is released, so a gap is fixed once, in the tokens, not on every page that uses them.'
  const shadcn = 'shadcn/ui’s default colours miss in three places: supporting text on a muted area, field borders and the focus ring.'
  if (failing) return `${system === 'shadcn' ? `${shadcn} ` : ''}${why} Change the values below in your token file and import again.`
  return system === 'shadcn' ? `${shadcn} These values fix all three. ${why}` : why
}
