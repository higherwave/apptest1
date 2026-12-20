// A case study as a storyboard-style page that prints: the title and how it turned out across the top, then one panel for each beat of the story (the problem, what
// people said, what was decided, what happened). Two sources, one layout: a project's brief (built from its research) and a case study written by hand. The HTML is
// complete in itself (inline styles, nothing fetched) so the PDF service never needs the network, and every piece of user text is escaped. Pure: no I/O.
import type { CaseBrief } from './case-briefs.js'
import type { CaseStudy } from './insights.js'
import { esc } from './launch-export.js'

type Panel = { heading: string; lines: { text: string; sub?: string }[]; quotes?: { text: string; by: string }[]; empty: string }
export type Sheet = { title: string; kicker: string; outcome: string | null; panels: Panel[] }

const month = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '')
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

const STYLE = `
  @page { size: Letter landscape; margin: 0.6in; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif; color: #1f2933; font-size: 10pt; line-height: 1.4; margin: 0; }
  .kicker { font-size: 9pt; color: #5c6773; margin: 0 0 4pt; }
  h1 { font-size: 22pt; margin: 0 0 8pt; line-height: 1.15; }
  .outcome { border-radius: 8pt; padding: 10pt 14pt; background: #e3f4ea; font-size: 12pt; margin: 0 0 14pt; }
  .board { display: grid; grid-template-columns: 1fr 1fr; gap: 10pt; }
  .panel { border: 1px solid #d6dbe0; border-radius: 8pt; padding: 10pt 12pt; break-inside: avoid; }
  .panel h2 { font-size: 9pt; letter-spacing: 0.02em; color: #5c6773; margin: 0 0 6pt; font-weight: 600; }
  .panel p { margin: 0 0 5pt; }
  .sub { color: #5c6773; font-size: 9pt; }
  blockquote { margin: 0 0 6pt; padding-left: 8pt; border-left: 3px solid #22a36c; }
  blockquote p { margin: 0; font-style: italic; }
  .muted { color: #5c6773; }
  .foot { margin-top: 12pt; font-size: 8.5pt; color: #5c6773; }
`

export function caseStudyHtml(sheet: Sheet, at: Date = new Date()): string {
  const panel = (p: Panel) => {
    const body = [
      ...p.lines.map((l) => `<p>${esc(l.text)}${l.sub ? ` <span class="sub">· ${esc(l.sub)}</span>` : ''}</p>`),
      ...(p.quotes ?? []).map((q) => `<blockquote><p>“${esc(q.text)}”</p><p class="sub">${esc(q.by)}</p></blockquote>`),
    ]
    return `<section class="panel"><h2>${esc(p.heading)}</h2>${body.length ? body.join('') : `<p class="muted">${esc(p.empty)}</p>`}</section>`
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(sheet.title)}: case study</title><style>${STYLE}</style></head><body>
<p class="kicker">Case study${sheet.kicker ? ` · ${esc(sheet.kicker)}` : ''}</p>
<h1>${esc(sheet.title)}</h1>
${sheet.outcome ? `<p class="outcome">${esc(sheet.outcome)}</p>` : ''}
<div class="board">${sheet.panels.map(panel).join('')}</div>
<p class="foot">Made ${esc(at.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }))}. A snapshot: the case keeps changing as new readings come in.</p>
</body></html>`
}

export const caseFileName = (title: string) => `${title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'case-study'}-case-study.pdf`
