import type { Db, Queryable } from './db.js'
import { moveToTrash, RETENTION_DAYS } from './trash.js'
import { dropLaunchRequestsOf } from './launch-approvals.js'
import type { CreateProjectInput, SavePlanInput, SaveTasksInput } from './schemas.js'
import { DEFAULT_STAGES, TINTS } from './schemas.js'
import { assertAreasUsable } from './areas.js'
import { insertMany } from './sql.js'
import { claimVersion } from './versioning.js'
import { teamCondition, type Scope } from './teams.js'

// New projects take tints in the order the prototype hands them out.
const PALETTE = ['cream', 'mint', 'coral', 'yellow', 'lavender', 'sky', 'blue', 'rose'] as const satisfies readonly (typeof TINTS)[number][]

export type ProjectSummary = {
  id: string
  name: string
  color: string
  template: string | null
  /** The research methods chosen in the test plan, in the order saved. */
  methods: string[]
  status: 'draft' | 'analyzed'
  sessions: number
  themes: number
  highPriority: number
  /** Measures set on the project's launch (how the release will be judged). */
  measurements: number
  createdAt: string
  version: number
  /** The team the project belongs to. */
  teamId: string | null
  teamName: string | null
}

// Themes are counted from the project's current analysis run only: the latest completed run that no
// newer run has replaced. Status is derived from that count, never stored.
const LIST_SQL = `
  select p.id, p.name, p.color, tpl.name as template, p.created_at, p.version, p.team_id, tm.name as team_name,
         coalesce((select st.methods from research.studies st where st.project_id = p.id), '{}') as methods,
         (select count(*) from research.transcripts tr where tr.project_id = p.id)::int as sessions,
         coalesce(t.themes, 0)::int as themes,
         coalesce(t.high, 0)::int as high_priority,
         (select count(*) from delivery.launch_measures m join delivery.launches l on l.id = m.launch_id where l.project_id = p.id)::int as measurements
  from core.projects p
  left join core.templates tpl on tpl.id = p.template_id
  left join core.teams tm on tm.id = p.team_id
  left join lateral (
    select count(*) as themes, count(*) filter (where th.suggested_priority = 'high') as high
    from research.themes th
    where th.project_id = p.id
      and th.run_id = (
        select r.id from core.agent_runs r
        where r.project_id = p.id and r.kind = 'analysis' and r.status = 'complete' and r.superseded_at is null
        order by r.started_at desc limit 1)
  ) t on true
  where p.workspace_id = $1 and p.kind = 'research' and __TEAM__
  order by p.created_at desc, p.name`

// With a scope the list holds only the projects of teams the caller may see; without one (a script, a digest) it holds the workspace's.
export async function listProjects(db: Queryable, workspaceId: string, scope?: Pick<Scope, 'anonymous' | 'role' | 'teams'>): Promise<ProjectSummary[]> {
  const cond = scope ? teamCondition(scope, 'p', 2) : { sql: 'true', params: [] }
  const { rows } = await db.query(LIST_SQL.replace('__TEAM__', cond.sql), [workspaceId, ...cond.params])
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    template: r.template ?? null,
    methods: r.methods ?? [],
    status: r.themes > 0 ? 'analyzed' : 'draft',
    sessions: r.sessions,
    themes: r.themes,
    highPriority: r.high_priority,
    measurements: r.measurements,
    createdAt: new Date(r.created_at).toISOString(),
    version: r.version,
    teamId: r.team_id ?? null,
    teamName: r.team_name ?? null,
  }))
}

// Templates ----------------------------------------------------------------------------------------

export type TemplateSummary = {
  key: string
  name: string
  description: string | null
  what: string
  jtbd: { when: string; want: string; so: string }
  outcomes: string[]
  methods: string[]
  tasks: { prompt: string; followUps: string[] }[]
}

export async function listTemplates(db: Queryable, workspaceId: string): Promise<TemplateSummary[]> {
  const { rows } = await db.query(
    `select key, name, description, body from core.templates where workspace_id = $1 and kind = 'study' order by key`,
    [workspaceId],
  )
  const order = ['usability', 'discovery', 'concept', 'blank']
  return rows
    .map((r) => ({
      key: r.key as string,
      name: r.name as string,
      description: (r.description as string | null) ?? null,
      what: r.body.what ?? '',
      jtbd: { when: r.body.jWhen ?? '', want: r.body.jWant ?? '', so: r.body.jSo ?? '' },
      outcomes: r.body.outcomes ?? [],
      methods: r.body.methods ?? [],
      tasks: (r.body.tasks ?? []).map((t: { q: string; fups?: string[] }) => ({ prompt: t.q, followUps: t.fups ?? [] })),
    }))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
}

// Test items: replaced as a whole on every save, since nothing else refers to them.
// Create and delete ----------------------------------------------------------------------------------

export class TemplateMissing extends Error {}

// Creates the project, its test plan, journey stages, participants and the template's starter tasks in
// one transaction, and records it in the audit log.
export async function createProject(db: Db, ctx: { workspaceId: string; userId: string; teamId?: string }, input: CreateProjectInput): Promise<string> {
  return db.transaction((tx) => createProjectIn(tx, ctx, input))
}

/** The same, inside a transaction the caller already has open, so a caller can add to the new project and have all of it succeed or none of it. */
export async function createProjectIn(tx: Queryable, ctx: { workspaceId: string; userId: string; teamId?: string }, input: CreateProjectInput): Promise<string> {
  {
    const tpl = (await tx.query(`select id, body from core.templates where workspace_id = $1 and kind = 'study' and key = $2`, [ctx.workspaceId, input.templateKey])).rows[0]
    if (!tpl) throw new TemplateMissing(input.templateKey)

    // The next tint nobody in the workspace is using yet; once all are used, start over.
    const used = new Set((await tx.query(`select color from core.projects where workspace_id = $1`, [ctx.workspaceId])).rows.map((r) => r.color))
    const color = PALETTE.find((c) => !used.has(c)) ?? PALETTE[used.size % PALETTE.length]

    const projectId = (
      await tx.query(
        `insert into core.projects (workspace_id, name, color, kind, template_id, owner_id, created_by, updated_by, team_id)
         values ($1, $2, $3, 'research', $4, $5, $5, $5, $6) returning id`,
        [ctx.workspaceId, input.name, color, tpl.id, ctx.userId, ctx.teamId ?? null],
      )
    ).rows[0].id as string

    const w = ctx.workspaceId
    await insertMany(tx, 'research.studies', [{ project_id: projectId, workspace_id: w, methods: input.methods, what_testing: input.description, created_by: ctx.userId, updated_by: ctx.userId }])
    await insertMany(tx, 'research.study_stages', DEFAULT_STAGES.map((name, position) => ({ workspace_id: w, study_id: projectId, position, name })))
    await insertMany(tx, 'research.participants', input.participants.map((p, position) => ({
      workspace_id: w, project_id: projectId, position, name: p.name, role: p.role, email: p.email.toLowerCase(), phone: p.phone, account: p.account ?? null, session_minutes: p.sessionMinutes, created_by: ctx.userId, updated_by: ctx.userId,
    })))

    // Starter tasks from the template: each question, then its follow-ups as children.
    const tasks: { q: string; fups?: string[] }[] = tpl.body.tasks ?? []
    for (const [i, t] of tasks.entries()) {
      const parent = (await tx.query(`insert into research.tasks (workspace_id, project_id, position, prompt) values ($1, $2, $3, $4) returning id`, [w, projectId, i, t.q])).rows[0].id
      await insertMany(tx, 'research.tasks', (t.fups ?? []).map((f, j) => ({ workspace_id: w, project_id: projectId, parent_task_id: parent, position: j, prompt: f })))
    }

    await insertMany(tx, 'core.audit_log', [{ workspace_id: w, actor_id: ctx.userId, entity: 'core.projects', entity_id: projectId, verb: 'created', after: { name: input.name, template: input.templateKey } }])
    return projectId
  }
}

// Deleting moves the project, with everything under it, to the Trash for 90 days (server/trash.ts); `permanent` deletes it for good. Either way the audit
// log keeps the name, who did it and when, because it has no foreign key to the project.
export async function deleteProject(db: Db, ctx: { workspaceId: string; userId: string }, projectId: string, opts: { permanent?: boolean } = {}): Promise<boolean> {
  return db.transaction(async (tx) => {
    const row = (await tx.query(`select name from core.projects where id = $1 and workspace_id = $2 and kind = 'research'`, [projectId, ctx.workspaceId])).rows[0]
    if (!row) return false
    await insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.projects', entity_id: projectId, verb: opts.permanent ? 'deleted permanently' : 'deleted', before: { name: row.name }, after: opts.permanent ? null : { restorableForDays: RETENTION_DAYS } }])
    if (opts.permanent) {
      await dropLaunchRequestsOf(tx, projectId)
      await tx.query(`delete from core.projects where id = $1`, [projectId])
    } else await moveToTrash(tx, ctx, 'project', projectId, row.name as string)
    return true
  })
}

export async function getProjectSummary(db: Queryable, workspaceId: string, projectId: string): Promise<ProjectSummary | undefined> {
  return (await listProjects(db, workspaceId)).find((p) => p.id === projectId)
}

// Detail, step availability and saves -----------------------------------------------------------------

export type ProjectDetail = ProjectSummary & {
  study: { methods: string[] }
  /** A short orientation for the whole project (research.studies.what_testing). */
  description: string | null
  stages: { position: number; name: string }[]
  participants: { id: string; name: string; role: string | null; email: string; phone: string | null; account: string | null; sessionMinutes: number | null }[]
  tasks: { id: string; prompt: string; areaId: string | null; followUps: { id: string; prompt: string }[] }[]
}

export async function getProjectDetail(db: Queryable, workspaceId: string, projectId: string): Promise<ProjectDetail | undefined> {
  const summary = await getProjectSummary(db, workspaceId, projectId)
  if (!summary) return undefined
  const study = (await db.query(`select methods, what_testing from research.studies where project_id = $1`, [projectId])).rows[0]
  const stages = (await db.query(`select position, name from research.study_stages where study_id = $1 order by position`, [projectId])).rows
  const participants = (await db.query(`select id, name, role, email, phone, account, session_minutes from research.participants where project_id = $1 order by position, name`, [projectId])).rows
  const tasks = (await db.query(`select id, parent_task_id, prompt, area_id from research.tasks where project_id = $1 order by position`, [projectId])).rows
  return {
    ...summary,
    study: { methods: study?.methods ?? [] },
    description: study?.what_testing ?? null,
    stages: stages.map((s) => ({ position: s.position, name: s.name })),
    participants: participants.map((p) => ({ id: p.id, name: p.name, role: p.role ?? null, email: p.email, phone: p.phone ?? null, account: p.account ?? null, sessionMinutes: p.session_minutes ?? null })),
    tasks: tasks
      .filter((t) => !t.parent_task_id)
      .map((t) => ({ id: t.id, prompt: t.prompt, areaId: t.area_id ?? null, followUps: tasks.filter((f) => f.parent_task_id === t.id).map((f) => ({ id: f.id, prompt: f.prompt })) })),
  }
}

export type StepKey = 'plan' | 'participants' | 'transcripts' | 'themes' | 'storyboard' | 'prio' | 'requirements' | 'design' | 'stories' | 'launch'
export type StageInfo = { tabs: Record<StepKey, { enabled: boolean; hint: string | null }> }

// The server decides which steps are open, so the page never re-derives the rules:
//   Test Plan (with its two tabs), Participants, Transcripts: always (the project exists).
//   Themes, Storyboard, Priorities, Requirements: the current analysis has at least one theme.
//   Design and Stories: a requirements document of this project is published. (Measure is a place of its own, across projects.)
//   Launch: the project has themes, so the go signals can start early; the answers come as the work does.
// A person who can only READ the project (the read-only demo visitor, a viewer, a leader looking at another team's project) cannot start what is missing, so a step that has nothing to show yet
// is locked for them, with the reason, instead of opening on an empty page they can do nothing with: the storyboard until it is written, Requirements until a document exists, Launch until one has started.
export async function getProjectStage(db: Queryable, workspaceId: string, projectId: string, canEdit = true): Promise<StageInfo | undefined> {
  const summary = await getProjectSummary(db, workspaceId, projectId)
  if (!summary) return undefined
  const exists = async (sql: string) => (await db.query(`select exists (${sql}) as yes`, [projectId])).rows[0].yes as boolean
  const published = await exists(`select 1 from delivery.specs where project_id = $1 and status = 'published'`)
  const analyzed = summary.themes > 0
  const open = { enabled: true, hint: null }
  const needAnalysis = { enabled: analyzed, hint: analyzed ? null : 'Save and analyze a transcript first' }
  // Steps whose content has to be created first. An editor opens them to create it; a reader sees them locked until it exists.
  const madeFirst = async (sql: string, why: string) => {
    if (!analyzed || canEdit) return needAnalysis
    return (await exists(sql)) ? open : { enabled: false, hint: why }
  }
  return {
    tabs: {
      plan: open, participants: open, transcripts: open,
      themes: needAnalysis, prio: needAnalysis,
      storyboard: await madeFirst(`select 1 from research.storyboards where project_id = $1`, 'The storyboard has not been written yet'),
      requirements: await madeFirst(`select 1 from delivery.specs where project_id = $1`, 'Requirements have not been started'),
      design: { enabled: published, hint: published ? null : 'Publish the requirements first' },
      stories: { enabled: published, hint: published ? null : 'Publish the requirements first' },
      launch: await madeFirst(`select 1 from delivery.launches where project_id = $1`, 'No launch has been started'),
    },
  }
}

export { ProjectNotFound, VersionConflict } from './versioning.js'

const audit = (tx: Queryable, ctx: { workspaceId: string; userId: string }, projectId: string, verb: string, after: Record<string, unknown>) =>
  insertMany(tx, 'core.audit_log', [{ workspace_id: ctx.workspaceId, actor_id: ctx.userId, entity: 'core.projects', entity_id: projectId, verb, after }])

export class UnknownParticipant extends Error {}

// Saves the whole test plan page in one go, against one version: name, methods, test items and participants.
// Participants are matched by id: existing ones are updated in place (so speakers matched to them stay matched), new ones
// are added, and ones left out are removed. Order follows the list.
export async function savePlan(db: Db, ctx: { workspaceId: string; userId: string }, projectId: string, expected: number, input: SavePlanInput): Promise<void> {
  await db.transaction(async (tx) => {
    await claimVersion(tx, ctx, projectId, expected, input.name)
    await tx.query(`update research.studies set methods = $2, what_testing = $3, updated_by = $4 where project_id = $1`, [projectId, input.methods, input.description, ctx.userId])

    if (input.participants) {
      const existing = new Set((await tx.query(`select id from research.participants where project_id = $1`, [projectId])).rows.map((r) => r.id as string))
      const keep = new Set<string>()
      for (const [position, p] of input.participants.entries()) {
        if (p.id) {
          if (!existing.has(p.id)) throw new UnknownParticipant(p.id)
          keep.add(p.id)
          await tx.query(
            `update research.participants set name = $2, role = $3, email = $4, phone = $5, session_minutes = $6, position = $7, updated_by = $8, account = case when $9::boolean then $10 else account end where id = $1`,
            [p.id, p.name, p.role, p.email.toLowerCase(), p.phone, p.sessionMinutes, position, ctx.userId, p.account !== undefined, p.account ?? null],
          )
        } else {
          await tx.query(
            `insert into research.participants (workspace_id, project_id, position, name, role, email, phone, session_minutes, account, created_by, updated_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $10, $9, $9)`,
            [ctx.workspaceId, projectId, position, p.name, p.role, p.email.toLowerCase(), p.phone, p.sessionMinutes, ctx.userId, p.account ?? null],
          )
        }
      }
      const remove = [...existing].filter((id) => !keep.has(id))
      if (remove.length) await tx.query(`delete from research.participants where id = any($1::uuid[])`, [remove])
    }
    await audit(tx, ctx, projectId, 'plan_saved', { name: input.name, ...(input.participants ? { participants: input.participants.length } : {}) })
  })
}

// Tasks have no outside references, so the list is replaced as a whole, questions then follow-ups.
export async function saveTasks(db: Db, ctx: { workspaceId: string; userId: string }, projectId: string, expected: number, input: SaveTasksInput): Promise<void> {
  await db.transaction(async (tx) => {
    await claimVersion(tx, ctx, projectId, expected)
    const had = new Set((await tx.query(`select area_id from research.tasks where project_id = $1 and area_id is not null`, [projectId])).rows.map((r) => r.area_id as string))
    await assertAreasUsable(tx, ctx.workspaceId, input.tasks.map((t) => t.areaId), had)
    await tx.query(`delete from research.tasks where project_id = $1`, [projectId])
    for (const [i, t] of input.tasks.entries()) {
      const parent = (await tx.query(`insert into research.tasks (workspace_id, project_id, position, prompt, area_id, created_by, updated_by) values ($1, $2, $3, $4, $6, $5, $5) returning id`, [ctx.workspaceId, projectId, i, t.prompt, ctx.userId, t.areaId ?? null])).rows[0].id
      await insertMany(tx, 'research.tasks', t.followUps.map((f, j) => ({ workspace_id: ctx.workspaceId, project_id: projectId, parent_task_id: parent, position: j, prompt: f, created_by: ctx.userId, updated_by: ctx.userId })))
    }
    await audit(tx, ctx, projectId, 'tasks_saved', { count: input.tasks.length })
  })
}
