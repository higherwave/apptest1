import { COLUMNS } from '../shared/board.mjs'
import type { Queryable } from './db.js'

export type StoryStatus = (typeof COLUMNS)[number]
export type BoardStory = {
  id: string
  key: string
  kind: 'requirement' | 'open_question'
  title: string
  status: StoryStatus
  position: number
  priority: 'low' | 'medium' | 'high'
  ownerTeam: string | null
  summary: string | null
  whyItMatters: string | null
  nextStep: string | null
  /** Set when the document no longer agrees with this story (see "Update board"). */
  syncNote: string | null
  theme: { id: string; title: string; category: string; participantCount: number; totalParticipants: number } | null
  criteriaMet: number
  criteriaTotal: number
  version: number
}
export type ChecklistItem = { id: string; kind: 'criterion' | 'task'; text: string; met: boolean; position: number }
export type StoryDetail = BoardStory & { specId: string; checklist: ChecklistItem[] }
export type Board = {
  specId: string
  specName: string
  projectId: string
  projectName: string
  stories: BoardStory[]
  themes: { id: string; title: string; count: number }[]
}

export class NoBoard extends Error {}
export class StoryNotFound extends Error {}

const STORY_SQL = `
  select s.id, s.spec_id, s.key, s.kind, s.title, s.status, s.position::float8 as position, s.priority, s.owner_team, s.summary, s.why_it_matters, s.next_step, s.sync_note, s.version,
         t.id as theme_id, coalesce(o.title, t.title) as theme_title, t.category as theme_category, st.participant_count::int as ppl, st.total_participants::int as total,
         (select count(*)::int from delivery.story_checklist c where c.story_id = s.id and c.kind = 'criterion') as criteria_total,
         (select count(*)::int from delivery.story_checklist c where c.story_id = s.id and c.kind = 'criterion' and c.met) as criteria_met
  from delivery.stories s
  left join research.themes t on t.id = s.theme_id
  left join research.theme_overrides o on o.theme_id = t.id
  left join research.theme_stats st on st.theme_id = t.id`

function toStory(r: Record<string, any>): BoardStory {
  return {
    id: r.id, key: r.key, kind: r.kind, title: r.title, status: r.status, position: Number(r.position), priority: r.priority, ownerTeam: r.owner_team ?? null,
    summary: r.summary ?? null, whyItMatters: r.why_it_matters ?? null, nextStep: r.next_step ?? null, syncNote: r.sync_note ?? null,
    theme: r.theme_id ? { id: r.theme_id, title: r.theme_title, category: r.theme_category, participantCount: r.ppl ?? 0, totalParticipants: r.total ?? 0 } : null,
    criteriaMet: r.criteria_met, criteriaTotal: r.criteria_total, version: r.version,
  }
}

// The board of a project: its most recently published document's stories.
export async function getBoard(db: Queryable, workspaceId: string, projectId: string): Promise<Board> {
  const spec = (
    await db.query(
      `select s.id, s.name, p.id as project_id, p.name as project_name from delivery.specs s join core.projects p on p.id = s.project_id
       where s.project_id = $1 and s.workspace_id = $2 and s.status = 'published' order by s.published_at desc limit 1`,
      [projectId, workspaceId],
    )
  ).rows[0]
  if (!spec) throw new NoBoard()
  const rows = (await db.query(`${STORY_SQL} where s.spec_id = $1 order by s.position, s.key`, [spec.id])).rows
  const stories = rows.map(toStory)
  const themes = new Map<string, { id: string; title: string; count: number }>()
  for (const s of stories) {
    if (!s.theme) continue
    const t = themes.get(s.theme.id) ?? { id: s.theme.id, title: s.theme.title, count: 0 }
    t.count++
    themes.set(s.theme.id, t)
  }
  return { specId: spec.id, specName: spec.name, projectId: spec.project_id, projectName: spec.project_name, stories, themes: [...themes.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)) }
}

export async function getStory(db: Queryable, workspaceId: string, storyId: string): Promise<StoryDetail | undefined> {
  const r = (await db.query(`${STORY_SQL} where s.id = $1 and s.workspace_id = $2`, [storyId, workspaceId])).rows[0]
  if (!r) return undefined
  const checklist = (await db.query(`select id, kind, text, met, position from delivery.story_checklist where story_id = $1 order by position`, [storyId])).rows
  return { ...toStory(r), specId: r.spec_id, checklist: checklist.map((c) => ({ id: c.id, kind: c.kind, text: c.text, met: c.met, position: c.position })) }
}
