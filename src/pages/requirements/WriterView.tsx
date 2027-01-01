import { ChevronDown, ChevronUp } from '@carbon/icons-react'
import { Button, InlineNotification, Modal, Tag, TextArea } from '@carbon/react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { BoardSyncPlan, SpecDetail, SpecStep } from '../../api/client'
import { CATEGORY_LABEL } from '../themes/themeEdits'
import { ClampedBlock } from './ClampedBlock'
import { useConfluence } from '../../api/hooks'
import { ConfluencePreview } from './ConfluencePreview'
import { StepCard } from './StepCard'
import { T } from '../../../shared/terms.mjs'
import { lockText } from '../../components/lockText'
import styles from './WriterView.module.scss'
import { LoadingSkeleton } from '../../components/Skeletons'

/** What the page is busy with, step by step: approving a step, then (once that has gone through) writing the next one; or a redo. */
export type StepWork = { kind: 'approve' | 'write' | 'redo'; id: string; nextId: string | null }

export type WriterViewProps = {
  state: 'loading' | 'error' | 'ready'
  spec?: SpecDetail
  canEdit: boolean
  /** May send to Confluence: an owner or editor, even once the project is locked (publishing locks it, and sending is the step after publishing). */
  canSend: boolean
  busy: boolean
  errorText?: string
  notice?: string
  freshStepId: string | null
  /** Goes up each time the document has just become ready to publish (or to update the board), so the page brings the banner into view. */
  readyCue: number
  work: StepWork | null
  stepError: { id: string; text: string } | null
  editingId: string | null
  draft: string
  redoing: SpecStep | null
  redoText: string
  onToggleTheme: (themeId: string, included: boolean) => void
  onDraft: (text: string) => void
  onEditStart: (step: SpecStep) => void
  onEditSave: () => void
  onEditCancel: () => void
  onApprove: (step: SpecStep) => void
  onWrite: (step: SpecStep) => void
  onRedo: (step: SpecStep) => void
  onRedoText: (text: string) => void
  onSubmitRedo: () => void
  onCancelRedo: () => void
  onPublish: () => void
  /** Set while the owner is asked to confirm: who will be asked for an answer when the requirements are published. Null when the question is not showing. */
  publishAsk: { name: string; steps: string }[] | null
  onCancelPublish: () => void
  onConfirmPublish: () => void
  onViewStories: () => void
  onViewDesign: () => void
  onBack: () => void
  boardPlan: BoardSyncPlan | null
  boardError?: string
  onUpdateBoard: () => void
  onCancelBoard: () => void
  onConfirmBoard: () => void
  startOverOpen: boolean
  startOverError?: string
  /** Published, non-stand-alone documents: the project's lock, and whether the caller may return the requirements to draft. */
  lock: { locked: boolean; permanent: boolean; canReopen: boolean } | null
  reopenOpen: boolean
  reopenReason: string
  reopenError?: string
  onReopen: () => void
  onReopenReason: (text: string) => void
  onCancelReopen: () => void
  onConfirmReopen: () => void
  onStartOver: () => void
  onCancelStartOver: () => void
  onConfirmStartOver: () => void
}

const OUTPUTS = [
  { key: 'brief', label: 'Product Brief' },
  { key: 'document', label: 'Requirements Doc' },
] as const

// Arrow keys, Home and End move between the two tabs, as in any tab strip.
function onTabKeys(e: KeyboardEvent<HTMLDivElement>) {
  const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')]
  const at = tabs.indexOf(document.activeElement as HTMLElement)
  if (at < 0) return
  const next = e.key === 'ArrowRight' ? (at + 1) % tabs.length : e.key === 'ArrowLeft' ? (at - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1
  if (next < 0) return
  e.preventDefault()
  tabs[next].focus()
  tabs[next].click()
}

// Presentational: the writer. Steps on the left are reviewed one at a time; the product brief and the requirements
// document on the right build up as steps are approved.
export function WriterView(p: WriterViewProps) {
  const { state, spec } = p
  const [themesOpen, setThemesOpen] = useState(false)
  const [output, setOutput] = useState<'brief' | 'document'>('brief')
  const [confluenceOpen, setConfluenceOpen] = useState(false)
  const confluence = useConfluence(p.spec?.id, p.spec?.status === 'published')
  const banner = useRef<HTMLElement>(null)
  useEffect(() => {
    if (p.readyCue === 0 || !banner.current) return
    setOutput('document') // the document is what happens next, so it is the one to see
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' })
    banner.current.focus({ preventScroll: true })
  }, [p.readyCue])
  if (state === 'loading') return <LoadingSkeleton label="Loading the document" shape="panel" rows={10} />
  if (state === 'error' || !spec) return <InlineNotification kind="warning" lowContrast hideCloseButton title="Requirements" subtitle={p.errorText} />
  const published = spec.status === 'published'
  const boardWaiting = p.canEdit && spec.boardChanges !== null && spec.boardChanges > 0
  const locked = !p.canEdit

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        {spec.standalone && (
          <Button kind="ghost" size="sm" onClick={p.onBack}>
            ← Back
          </Button>
        )}
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{spec.standalone ? spec.name : 'Requirements'}</h1>
          <Tag size="sm" type={published ? 'green' : 'gray'}>
            {published ? 'Published' : 'Draft'}
          </Tag>
        </div>
        <p className={styles.source}>
          {spec.standalone ? 'Stand-alone document, drafted from a description.' : `Built from ${spec.projectName} · ${spec.sessions} ${spec.sessions === 1 ? 'session' : 'sessions'} · ${spec.themes.length} themes`}
        </p>
      </header>

      {(published || (spec.canPublish && p.canEdit)) && (
        <section ref={banner} tabIndex={-1} className={styles.ready} aria-label={published ? 'Published' : 'Ready to publish'}>
          {published ? (
            <>
              <h2 className={styles.blockTitle}>Published {spec.publishedAt ? new Date(spec.publishedAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : ''}</h2>
              <p className={styles.para}>
                {spec.preview.requirements} requirements and {spec.preview.openQuestions} open questions are on the board.
              </p>
              {!spec.standalone && p.canEdit && spec.boardChanges !== null && spec.boardChanges > 0 && (
                <p className={styles.para}>
                  The board no longer matches this document: {spec.boardChanges} {spec.boardChanges === 1 ? 'change is' : 'changes are'} waiting.
                </p>
              )}
              {!spec.standalone && spec.boardChanges === 0 && <p className={styles.muted}>The board matches this document.</p>}
              {confluence.data?.page && (
                <p className={styles.muted} data-testid="confluence-sent-line">
                  Sent to Confluence · updated {new Date(confluence.data.page.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} ·{' '}
                  <a href={confluence.data.page.url} target="_blank" rel="noopener noreferrer">
                    View page
                  </a>
                </p>
              )}
              {!spec.standalone && p.lock?.locked && <p className={styles.muted}>{lockText(p.lock.permanent)}</p>}
              <div className={styles.bannerActions}>
                {/* Open to everyone, the read-only demo included: it is a preview and writes nothing. */}
                <Button kind="primary" size="md" onClick={() => setConfluenceOpen(true)} data-testid="send-to-confluence">
                  Send requirements to Confluence
                </Button>
                {!spec.standalone && (
                  <>
                    <Button kind="secondary" size="md" onClick={p.onViewDesign}>
                      View design
                    </Button>
                    <Button kind="secondary" size="md" onClick={p.onViewStories}>
                      View stories
                    </Button>
                  </>
                )}
                {!spec.standalone && boardWaiting && (
                  <Button kind="primary" size="md" disabled={p.busy} onClick={p.onUpdateBoard}>
                    Update board
                  </Button>
                )}
                {!spec.standalone && p.lock?.canReopen && (
                  <Button kind="tertiary" size="md" disabled={p.busy} onClick={p.onReopen} data-testid="reopen-requirements">
                    Return to draft
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <h2 className={styles.blockTitle}>Ready to publish</h2>
              <p className={styles.para}>
                {spec.standalone
                  ? 'Every step is approved. Publishing marks this document final.'
                  : `Every step is approved. Publishing creates ${spec.preview.requirements} requirements and ${spec.preview.openQuestions} open questions on the Stories board, all in To Do.`}
              </p>
              <Button kind="primary" size="md" disabled={p.busy} onClick={p.onPublish}>
                Publish
              </Button>
            </>
          )}
        </section>
      )}

      {!published && spec.themeChanges && !spec.standalone && (
        <div className={styles.changed} data-testid="theme-changes">
          <InlineNotification
            kind="warning"
            lowContrast
            hideCloseButton
            title="The research changed after this draft was started"
            subtitle={`${changeText(spec.themeChanges)} Starting over discards this draft and drafts it again from the new themes. Nothing else is affected, because the requirements are not published.`}
          />
          {p.canEdit && (
            <Button kind="tertiary" size="md" disabled={p.busy} onClick={p.onStartOver} data-testid="start-over">
              Start over
            </Button>
          )}
        </div>
      )}
      {spec.stale && published && (
        <InlineNotification kind="info" lowContrast hideCloseButton title="Themes changed" subtitle="The project was analyzed again after this was published. The stories on the board still point at the themes they were made from." />
      )}
      {p.notice && <InlineNotification kind="info" lowContrast hideCloseButton title="Reloaded" subtitle={p.notice} />}
      {p.errorText && <InlineNotification kind="warning" lowContrast hideCloseButton title="Not done" subtitle={p.errorText} />}

      {spec.themes.length > 0 && (
        <section className={styles.context} aria-label="Themes used">
          <div className={styles.contextHead}>
            <h2 className={styles.sectionHeading}>Themes used</h2>
            <span className={styles.count}>
              {spec.themes.filter((t) => t.included).length} of {spec.themes.length} {spec.themes.length === 1 ? 'theme' : 'themes'} included
            </span>
            <Button
              kind="ghost"
              size="sm"
              className={styles.toggle}
              renderIcon={themesOpen ? ChevronUp : ChevronDown}
              aria-expanded={themesOpen}
              aria-controls="themes-used-list"
              onClick={() => setThemesOpen((o) => !o)}
            >
              {themesOpen ? 'Hide themes' : published ? 'Select a theme to include or exclude it' : 'Select a theme to exclude it'}
            </Button>
          </div>
          {themesOpen && (
            <div id="themes-used-list" className={styles.themeList}>
              <div className={styles.chips}>
                {spec.themes.map((t) => (
                  <Button
                    key={t.id}
                    size="sm"
                    kind={t.included ? 'secondary' : 'ghost'}
                    aria-pressed={t.included}
                    disabled={locked || p.busy}
                    title={`${CATEGORY_LABEL[t.category]} · ${t.participantCount} of ${t.totalParticipants} participants`}
                    onClick={() => p.onToggleTheme(t.id, !t.included)}
                  >
                    {t.title}
                  </Button>
                ))}
              </div>
              <p className={styles.help}>
                {published
                  ? 'Click a theme to include or exclude it. The board follows when you choose Update board.'
                  : 'Click a theme to exclude it. Changes apply to steps that have not started yet.'}
              </p>
            </div>
          )}
        </section>
      )}

      <div className={styles.columns}>
        <section className={styles.steps} aria-label="Agent reasoning">
          <h2 className={styles.sectionHeading}>Agent reasoning</h2>
          {spec.steps.map((step) => (
            <StepCard
              key={step.id}
              step={p.work?.kind === 'approve' && p.work.id === step.id ? { ...step, status: 'approved' } : step}
              progress={p.work?.kind === 'approve' && p.work.id === step.id ? 'approving' : p.work?.nextId === step.id ? 'writing' : p.work?.kind === 'redo' && p.work.id === step.id ? 'rewriting' : undefined}
              error={p.stepError?.id === step.id ? p.stepError.text : undefined}
              canEdit={p.canEdit}
              busy={p.busy}
              fresh={p.freshStepId === step.id}
              editing={p.editingId === step.id}
              draft={p.draft}
              onDraft={p.onDraft}
              onEditStart={() => p.onEditStart(step)}
              onEditSave={p.onEditSave}
              onEditCancel={p.onEditCancel}
              onApprove={() => p.onApprove(step)}
              canWrite={p.canEdit && !published && step.status === 'pending' && (spec.steps.find((s) => s.position === step.position - 1)?.status ?? 'approved') === 'approved'}
              onWrite={() => p.onWrite(step)}
              onRedo={() => p.onRedo(step)}
            />
          ))}
        </section>

        <aside className={styles.output} aria-label="Output">
          <div className={styles.outputHead}>
            <h2 className={styles.sectionHeading}>Output</h2>
            <div className={styles.tabs} role="tablist" aria-label="Output" onKeyDown={onTabKeys}>
              {OUTPUTS.map((o) => (
                <Button key={o.key} id={`output-tab-${o.key}`} role="tab" kind={output === o.key ? 'primary' : 'ghost'} size="sm" aria-selected={output === o.key} aria-controls={`output-panel-${o.key}`} tabIndex={output === o.key ? 0 : -1} onClick={() => setOutput(o.key)}>
                  {o.label}
                </Button>
              ))}
            </div>
          </div>
          <div id="output-panel-brief" role="tabpanel" aria-labelledby="output-tab-brief" hidden={output !== 'brief'} className={styles.brief}>
            <h2 className={styles.sectionHeading}>Product brief</h2>
            {!spec.brief.problem && <p className={styles.muted}>The brief builds as steps 1 to 3 are approved.</p>}
            {spec.brief.problem && (
              <>
                <h4 className={styles.small}>Problem</h4>
                <ClampedBlock label="the problem">
                  <p className={styles.para}>{spec.brief.problem}</p>
                </ClampedBlock>
              </>
            )}
            {spec.brief.users && (
              <>
                <h4 className={styles.small}>Users</h4>
                <ClampedBlock label="the users">
                  <p className={styles.para}>{spec.brief.users}</p>
                </ClampedBlock>
              </>
            )}
            {spec.brief.goals && (
              <>
                <h4 className={styles.small}>Goals</h4>
                <ClampedBlock label="the goals">
                  <ul className={styles.list}>
                    {spec.brief.goals.map((g) => (
                      <li key={g}>{g}</li>
                    ))}
                  </ul>
                </ClampedBlock>
              </>
            )}
            {spec.brief.locked && (
              <Tag size="sm" type="green">
                Brief locked. Drafting begins.
              </Tag>
            )}
          </div>

          <div id="output-panel-document" role="tabpanel" aria-labelledby="output-tab-document" hidden={output !== 'document'} className={styles.document}>
            <h2 className={styles.sectionHeading}>Requirements document</h2>
            {spec.document.length === 0 && <p className={styles.muted}>The requirements document builds as the steps after the brief are approved.</p>}
            {spec.document.map((b) => (
              <section key={b.heading} className={styles.block} aria-label={b.heading}>
                <h3 className={styles.blockHead}>{b.heading}</h3>
                <ClampedBlock label={b.heading.toLowerCase()}>
                  {b.lines.map((l) => (
                    <p key={l} className={styles.para}>
                      {l}
                    </p>
                  ))}
                </ClampedBlock>
              </section>
            ))}
          </div>

          {!p.canEdit && !published && <p className={styles.muted}>Editing is locked. Use &quot;Sign in&quot; or &quot;Unlock editing&quot; at the top of the page to review steps.</p>}
        </aside>
      </div>

      <ConfluencePreview open={confluenceOpen} spec={spec} state={confluence.data} canSend={p.canSend} onClose={() => setConfluenceOpen(false)} />
      <Modal
        open={p.redoing !== null}
        size="sm"
        modalHeading={`Redo: ${p.redoing?.title ?? ''}`}
        primaryButtonText="Submit"
        secondaryButtonText="Cancel"
        primaryButtonDisabled={!p.redoText.trim() || p.busy}
        onRequestClose={p.onCancelRedo}
        onRequestSubmit={p.onSubmitRedo}
      >
        <p className={styles.para}>Tell the agent what to change about this step.</p>
        <TextArea id="redo-instructions" labelText="Instructions" rows={4} placeholder="e.g. Focus on the new-patient flow" value={p.redoText} onChange={(e) => p.onRedoText(e.target.value)} />
      </Modal>
      <Modal
        open={p.publishAsk !== null}
        size="sm"
        modalHeading={(p.publishAsk ?? []).length ? 'Publish and ask for answers?' : 'Publish the requirements?'}
        primaryButtonText={(p.publishAsk ?? []).length ? 'Publish and ask' : 'Publish'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={p.busy}
        onRequestClose={p.onCancelPublish}
        onRequestSubmit={p.onConfirmPublish}
      >
        <p className={styles.para}>
          After you publish, this project is locked: its transcripts, themes and requirements can no longer be changed. Changes from here happen in a new project. A workspace owner or the final {T.approver} can return the requirements to draft until the first Jira ticket is created.
        </p>
        {(p.publishAsk ?? []).length > 0 && (
          <p className={styles.para}>Publishing also emails each {T.approver} what is wanted of them, and the launch&apos;s Slack thread gets one message with a link.</p>
        )}
        <ul className={styles.askList}>
          {(p.publishAsk ?? []).map((a) => (
            <li key={a.name}>
              <strong>{a.name}</strong>: {a.steps}
            </li>
          ))}
        </ul>
      </Modal>
      <Modal
        open={p.boardPlan !== null}
        size="sm"
        modalHeading="Update the board?"
        primaryButtonText="Update board"
        secondaryButtonText="Cancel"
        primaryButtonDisabled={p.busy}
        onRequestClose={p.onCancelBoard}
        onRequestSubmit={p.onConfirmBoard}
      >
        {p.boardPlan && (
          <>
            <BoardChanges title="Added to To Do" items={p.boardPlan.add} />
            <BoardChanges title="Removed (nobody had touched them)" items={p.boardPlan.remove} />
            <BoardChanges title="Kept, with a note (they have been worked on)" items={p.boardPlan.flag} />
            <BoardChanges title="Note removed" items={p.boardPlan.clear} />
            <p className={styles.para}>Stories that have been moved, edited, given criteria or sent to Jira are never removed.</p>
          </>
        )}
        {p.boardError && <InlineNotification kind="error" lowContrast hideCloseButton title="Board not updated" subtitle={p.boardError} />}
      </Modal>
      <Modal
        open={p.reopenOpen}
        size="sm"
        modalHeading="Return the requirements to draft?"
        primaryButtonText="Return to draft"
        secondaryButtonText="Cancel"
        primaryButtonDisabled={p.busy || p.reopenReason.trim().length < 3}
        onRequestClose={p.onCancelReopen}
        onRequestSubmit={p.onConfirmReopen}
      >
        <p className={styles.para}>
          The requirements go back to draft and the project unlocks so they can be edited. Everyone who was asked for an answer is told, and is asked again once you publish them again. The board keeps its stories. This is recorded in the audit log with your reason.
        </p>
        <TextArea id="reopen-reason" labelText="Why are you returning them to draft?" rows={3} value={p.reopenReason} onChange={(e) => p.onReopenReason(e.target.value)} />
        {p.reopenError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not returned to draft" subtitle={p.reopenError} />}
      </Modal>
      <Modal
        open={p.startOverOpen}
        danger alert
        size="sm"
        modalHeading="Start this document over?"
        primaryButtonText="Start over"
        secondaryButtonText="Cancel"
        onRequestClose={p.onCancelStartOver}
        onRequestSubmit={p.onConfirmStartOver}
      >
        <p>
          This discards the current draft and drafts a new one from the project&apos;s current themes. Nothing else is affected, because the requirements are not published. The draft goes to the Trash for 90 days.
        </p>
        {p.startOverError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not started over" subtitle={p.startOverError} />}
      </Modal>
    </div>
  )
}

function BoardChanges({ title, items }: { title: string; items: BoardSyncPlan['add'] }) {
  if (!items.length) return null
  return (
    <section className={styles.changes}>
      <h4 className={styles.small}>{title}</h4>
      <ul className={styles.list}>
        {items.map((c) => (
          <li key={`${c.key}-${c.reason}`}>
            {c.key} · {c.title} ({c.reason.toLowerCase()})
          </li>
        ))}
      </ul>
    </section>
  )
}

// What the analysis changed, in a sentence: "1 new theme, 2 changed, 1 dropped."
const changeText = (c: { added: string[]; removed: string[]; changed: string[] }) => {
  const parts = [
    c.added.length ? `${c.added.length} new ${c.added.length === 1 ? 'theme' : 'themes'}` : '',
    c.changed.length ? `${c.changed.length} changed` : '',
    c.removed.length ? `${c.removed.length} dropped` : '',
  ].filter(Boolean)
  return `The analysis ran again and the themes differ: ${parts.join(', ')}.`
}
