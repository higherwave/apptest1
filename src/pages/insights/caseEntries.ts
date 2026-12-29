import type { CaseBrief, CaseStudy } from '../../api/client'

// A case study as the storyboard sheet people see and download: a title, how it turned out, and a panel for each beat of the story. The same layout as the PDF
// (server/case-study-export.ts), for a project's brief and for a case study written by hand.
export type SheetPanel = { heading: string; lines: { text: string; sub?: string }[]; quotes?: { text: string; by: string }[]; empty: string }
export type Sheet = { title: string; kicker: string; outcome: string | null; panels: SheetPanel[] }

const month = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '')
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

export function sheetFromBrief(b: CaseBrief): Sheet {
  return {
    title: b.projectName,
    kicker: [b.template ?? 'Research study', plural(b.sessions, 'session'), plural(b.participants, 'participant')].join(' · '),
    outcome: b.outcome,
    panels: [
      { heading: 'The problem', lines: b.problem.map((t) => ({ text: t.title, sub: `${t.participantCount} of ${t.totalParticipants} participants` })), empty: 'No themes yet.' },
      { heading: 'What people said', lines: [], quotes: b.evidence.map((q) => ({ text: q.text, by: `${q.speaker} · on “${q.themeTitle}”` })), empty: 'No quotes yet.' },
      {
        heading: 'What we decided',
        lines: [...(b.decisions?.requirements ?? []).map((r) => ({ text: `${r.key} ${r.title}`, sub: `${r.priority} priority` })), ...(b.decisions?.alternatives ?? []).map((a) => ({ text: `Considered and rejected: ${a.title}` }))],
        empty: 'Nothing yet: the requirements are not published.',
      },
      {
        heading: 'What happened',
        lines: (b.results?.items ?? []).map((r) => ({
          text: `${r.key} ${r.metric ?? r.title}`,
          sub: [r.baseline ? `Before ${r.baseline}` : '', r.target ? `Goal ${r.target}` : '', r.latest ? `Latest (${r.latest.on}): ${r.latest.value}` : ''].filter(Boolean).join(' · '),
        })),
        empty: 'Nothing has been measured yet.',
      },
    ],
  }
}

export function sheetFromStudy(s: CaseStudy): Sheet {
  return {
    title: s.title,
    kicker: [s.ownerTeam, month(s.date)].filter(Boolean).join(' · '),
    outcome: s.outcome,
    panels: [
      { heading: 'What the team did', lines: s.summary ? [{ text: s.summary }] : [], empty: 'No summary yet.' },
      { heading: 'Based on', lines: s.themes.map((t) => ({ text: t.title, sub: t.area?.name })), empty: 'No themes.' },
      { heading: 'What people said', lines: [], quotes: s.quotes.map((q) => ({ text: q.text, by: `${q.speaker} · ${q.session}` })), empty: 'No quotes yet.' },
      { heading: 'What happened', lines: s.outcome ? [{ text: s.outcome }] : [], empty: 'Nothing has been recorded yet.' },
    ],
  }
}

/** What a gallery card shows where a prototype shows its picture: how many measures worked and which, or (with no measures) the outcome in words. */
export type Cover = { figure: string | null; line: string; measures: string[] }
const coverFromBrief = (b: CaseBrief): Cover => {
  const items = b.results?.items ?? []
  const worked = items.filter((r) => r.result === 'worked')
  if (!worked.length) return { figure: null, line: b.outcome ?? 'Nothing has been measured yet.', measures: [] }
  return { figure: `${worked.length} of ${items.length}`, line: items.length === 1 ? 'measure worked' : 'measures worked', measures: worked.map((r) => r.title) }
}

/** One entry of the gallery: a project's brief or a case study written by hand, with where it opens and where its PDF is. */
export type CaseEntry = { key: string; kind: 'p' | 'c'; id: string; sheet: Sheet; cover: Cover; pdfPath: string; prompt: string; study?: CaseStudy }
export const entriesOf = (briefs: CaseBrief[], cases: CaseStudy[]): CaseEntry[] => [
  ...briefs.map((b) => ({ key: `p-${b.projectId}`, kind: 'p' as const, id: b.projectId, sheet: sheetFromBrief(b), cover: coverFromBrief(b), pdfPath: `/projects/${b.projectId}/case-study.pdf`, prompt: b.prompt })),
  ...cases.map((c) => ({ key: `c-${c.id}`, kind: 'c' as const, id: c.id, sheet: sheetFromStudy(c), cover: { figure: null, line: c.outcome ?? 'Nothing has been recorded yet.', measures: [] }, pdfPath: `/insights/case-studies/${c.id}/pdf`, prompt: c.prompt, study: c })),
]
export const caseHref = (e: Pick<CaseEntry, 'kind' | 'id'>) => `/measure/case-studies/${e.kind}/${e.id}`
