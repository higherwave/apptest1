// Harmonic drift monitoring, slice 5: what a repo's CI sends about signed-in pages. The runner (design-rules monitor) opens each page in a browser with the team's read-only test account,
// reads it with the same page reader Harmonic uses, and sends the facts: colours, sizes, whether things have names. Never the words on the page, an address or a credential, and the
// schema is strict so that an extra field, or a string that is an address, is refused rather than kept. Harmonic works the findings out itself, with the workspace's own rules.
import { z } from 'zod'

const hex = z.string().regex(/^#[0-9a-f]{6}$/)
const MAX = 800
// A name for an element or font: a short label like button.save or input#email. An address is never one.
const label = z.string().min(1).max(100).refine((s) => !s.includes('://'), 'An address is not sent.')
const sel = label.max(80)
const whole = z.number().int().min(0).max(1_000_000)

const snapshotSchema = z
  .object({
    page: z.object({ lang: z.boolean(), title: z.boolean(), main: z.boolean(), h1: whole }).strict(),
    texts: z.array(z.object({ sel, fg: hex, bg: hex.nullable(), size: z.number().min(0).max(1000), bold: z.boolean(), family: label.or(z.literal('')) }).strict()).max(MAX),
    colors: z.array(z.object({ value: hex, uses: whole }).strict()).max(2000),
    fonts: z.array(z.object({ family: label, uses: whole }).strict()).max(200),
    inlineStyles: whole,
    images: z.object({ total: whole, missingAlt: z.array(sel).max(MAX) }).strict(),
    controls: z.array(z.object({ sel, tag: z.string().max(20), kind: z.enum(['link', 'button', 'field']), named: z.boolean(), w: z.number().min(0).max(100000), h: z.number().min(0).max(100000), inline: z.boolean() }).strict()).max(MAX),
    headings: z.array(z.number().int().min(1).max(6)).max(400),
    fakeControls: z.array(sel).max(200),
    truncated: z.boolean(),
    charts: z.array(z.object({ sel, named: z.boolean(), alternative: z.boolean(), colours: whole, legend: whole, bars: z.object({ count: whole, base: z.number().nullable() }).strict().nullable(), slices: whole }).strict()).max(50).optional(),
    fields: z.array(z.object({ sel, edge: hex.nullable(), fill: hex.nullable(), around: hex.nullable() }).strict()).max(60).optional(),
    focus: z.array(z.object({ sel, ring: hex.nullable(), around: hex.nullable() }).strict()).max(60).optional(),
  })
  .strict()

/** A page's name is chosen by the team in its runner's file. It is shown in Harmonic, so it must read as a name, not as an address. */
const pageName = z.string().trim().min(1).max(160).refine((s) => !s.includes('://'), 'Name the page, do not send its address.')

export const ciMonitorSchema = z
  .object({
    run: z.object({ branch: z.string().max(250).nullish(), commit: z.string().regex(/^[0-9a-f]{7,64}$/).nullish() }).strict().optional(),
    pages: z.array(z.object({ name: pageName, width: z.union([z.literal(1280), z.literal(1024)]), scheme: z.enum(['light', 'dark']).optional(), snapshot: snapshotSchema }).strict()).min(1).max(25),
  })
  .strict()

export type CiMonitorBody = z.output<typeof ciMonitorSchema>
