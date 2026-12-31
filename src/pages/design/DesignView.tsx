import { ChevronDown, ChevronUp, Link as LinkIcon } from '@carbon/icons-react'
import { startOpen } from '../../shell/startOpen'
import { Button, FileUploaderDropContainer, InlineNotification, Loading, Modal, Tag, TextArea, TextInput } from '@carbon/react'
import { useEffect, useRef, useState } from 'react'
import { designImageUrl, type Design, type DesignItem, type DesignRequest } from '../../api/client'
import { ProjectHeader } from '../project/ProjectHeader'
import { ClampedBlock } from '../requirements/ClampedBlock'
import { makeThumbnail } from './image'
import { DesignWork } from './DesignWork'
import styles from './DesignView.module.scss'
import { EmptyState } from '../../components/EmptyState'
import { LoadingSkeleton } from '../../components/Skeletons'

export type DesignViewProps = {
  state: 'loading' | 'error' | 'empty' | 'ready'
  design?: Design
  canEdit: boolean
  saving: boolean
  savedAt?: string
  errorText?: string
  /** A requirement key (R3) to open and bring into view when the table first shows, as the Stories panel's Design link asks. */
  openKey?: string | null
  onSave: (storyId: string, body: DesignRequest) => Promise<unknown>
  /** Requirements whose thumbnail is being taken from the link right now, and the reason one could not be (by requirement id). */
  capturing: ReadonlySet<string>
  captureErrors: Record<string, string>
  /** Asks the server for a thumbnail of the saved link; `replace` lets it overwrite an uploaded picture. */
  onCapture: (storyId: string, replace: boolean) => Promise<unknown>
  onGoRequirements: () => void
  /** Opens the Stories board with this requirement's card selected. */
  onViewStory: (key: string) => void
  /** Harmonic Current work is on and the person can see it: a requirement's design can be chosen from final versions (slice 6). */
  workAvailable?: boolean
  onChooseWork?: (storyId: string, versionId: string | null) => Promise<unknown>
}

const PRIORITY_LABEL = { high: 'High', medium: 'Medium', low: 'Low' } as const

// One requirement as an accordion item. The heading row is the requirement's title with what has been done so far; opened, it shows
// the research behind it, then the prototype (link and thumbnail) on the left and the design notes on the right. The link and the
// notes save when the field is left, if they changed; a picture saves as soon as it is chosen.
type Capture = Pick<DesignViewProps, 'capturing' | 'captureErrors' | 'onCapture'> & { enabled: boolean }
type Work = { available: boolean; onChoose?: DesignViewProps['onChooseWork'] }

function Row({ item, projectId, canEdit, open, onToggle, onSave, onViewStory, capture, work }: { item: DesignItem; projectId: string; canEdit: boolean; open: boolean; onToggle: () => void; onSave: DesignViewProps['onSave']; onViewStory: DesignViewProps['onViewStory']; capture: Capture; work: Work }) {
  return (
    <li className={styles.item} data-testid={`design-${item.key}`} data-open={open}>
      <h3 className={styles.itemHead}>
        <Button
          kind="ghost"
          size="md"
          className={styles.headButton}
          renderIcon={open ? ChevronUp : ChevronDown}
          aria-expanded={open}
          aria-controls={`design-body-${item.key}`}
          onClick={onToggle}
        >
          <span className={styles.headText}>
            <span className={styles.reqTitle}>
              {item.key} — {item.title}
            </span>
            <span className={styles.status}>
              {item.work ? (
                <Tag size="sm" type="green">Harmonic design</Tag>
              ) : (
                <Tag size="sm" type={item.prototypeUrl || item.hasImage ? 'green' : 'gray'}>
                  {item.prototypeUrl || item.hasImage ? 'Prototype' : 'No prototype'}
                </Tag>
              )}
              {item.work?.newerFinal && <Tag size="sm" type="blue">Newer final: version {item.work.newerFinal.number}</Tag>}
              {capture.capturing.has(item.storyId) && (
                <Tag size="sm" type="blue">
                  Capturing thumbnail…
                </Tag>
              )}
              <Tag size="sm" type={item.notes ? 'green' : 'gray'}>
                {item.notes ? 'Notes' : 'No notes'}
              </Tag>
            </span>
          </span>
        </Button>
      </h3>
      {open && <RowBody item={item} projectId={projectId} canEdit={canEdit} onSave={onSave} onViewStory={onViewStory} capture={capture} work={work} />}
    </li>
  )
}

const LINK_OK = /^https?:\/\/\S+$/i
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function RowBody({ item, projectId, canEdit, onSave, onViewStory, capture, work }: { item: DesignItem; projectId: string; canEdit: boolean; onSave: DesignViewProps['onSave']; onViewStory: DesignViewProps['onViewStory']; capture: Capture; work: Work }) {
  const [notes, setNotes] = useState(item.notes ?? '')
  const [pictureError, setPictureError] = useState<string | undefined>()
  const [linkOpen, setLinkOpen] = useState(false)
  const [link, setLink] = useState('')
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLButtonElement>(null)
  const clean = (v: string) => (v.trim() === '' ? null : v.trim())
  const body = (extra: Partial<DesignRequest> = {}): DesignRequest => ({ prototypeUrl: item.prototypeUrl, notes: clean(notes), ...extra })
  const commitNotes = () => {
    if (clean(notes) !== item.notes) void onSave(item.storyId, body())
  }
  const choose = async (files: File[]) => {
    setPictureError(undefined)
    const file = files[0]
    if (!file) return
    try {
      const picture = await makeThumbnail(file)
      await onSave(item.storyId, body({ image: picture }))
    } catch (err) {
      setPictureError(err instanceof Error ? err.message : 'The picture could not be added.')
    }
  }
  const openLink = () => {
    setLink(item.prototypeUrl ?? '')
    setLinkOpen(true)
  }
  const linkValid = LINK_OK.test(link.trim())
  const saveLink = () => {
    if (!linkValid) return
    setLinkOpen(false)
    void onSave(item.storyId, body({ prototypeUrl: link.trim() }))
  }
  const hasLink = !!item.prototypeUrl
  const busy = capture.capturing.has(item.storyId)
  const captureError = capture.captureErrors[item.storyId]
  const captureLabel = !item.hasImage ? 'Capture from link' : item.imageSource === 'capture' ? 'Refresh thumbnail' : 'Capture from link instead'
  const upload = () => picker.current?.click()
  const picture = item.hasImage ? <img className={styles.thumb} src={designImageUrl(item.storyId, item.version)} alt={`Prototype of ${item.key}: ${item.title}`} /> : null
  const open = (child: React.ReactNode) => (
    <a className={styles.frameLink} href={item.prototypeUrl ?? undefined} target="_blank" rel="noopener noreferrer" aria-label={`Open the prototype of ${item.key} in a new tab`}>
      {child}
    </a>
  )

  return (
    <div id={`design-body-${item.key}`} className={styles.itemBody}>
      <div className={styles.contextTop}>
        {(item.whyItMatters ?? item.summary) ? (
          <ClampedBlock label={`why ${item.key} matters`}>
            <p className={styles.why}>{item.whyItMatters ?? item.summary}</p>
          </ClampedBlock>
        ) : <span />}
        <span className={styles.priority}>{PRIORITY_LABEL[item.priority]} priority</span>
      </div>

      <div className={styles.split}>
        <div className={styles.cell}>
          <h4 className={styles.colHead}>Prototype</h4>
          <div
            className={styles.frame}
            data-frame
            data-filled={item.hasImage || hasLink}
            data-dragging={dragging}
            onDragOver={canEdit ? (e) => { e.preventDefault(); setDragging(true) } : undefined}
            onDragLeave={canEdit ? () => setDragging(false) : undefined}
            onDrop={canEdit ? (e) => { e.preventDefault(); setDragging(false); void choose([...e.dataTransfer.files]) } : undefined}
          >
            {item.hasImage && (hasLink ? open(picture) : picture)}
            {!item.hasImage && hasLink && open(
              <span className={styles.linkTile}>
                <LinkIcon size={32} aria-hidden />
                <span>{hostOf(item.prototypeUrl!)}</span>
              </span>,
            )}
            {!item.hasImage && !hasLink && (
              <div className={styles.empty}>
                <p className={styles.emptyText}>{item.work ? 'The design is chosen from Harmonic below' : canEdit ? 'Add the prototype' : 'No prototype yet'}</p>
                {canEdit && !item.work && <p className={styles.emptyHint}>Link the live prototype and a thumbnail is taken from it, upload a screenshot, or both. You can also drop an image here. Then note the design decisions on the right.</p>}
              </div>
            )}
            {busy && (
              <div className={styles.capturing} role="status" data-testid={`capturing-${item.key}`}>
                <Loading small withOverlay={false} description="Capturing a thumbnail" />
                <p className={styles.capturingText}>Capturing a thumbnail from the link…</p>
                <p className={styles.capturingHint}>This can take up to 20 seconds.</p>
              </div>
            )}
            {canEdit && (
              <div className={styles.actions} data-empty={!item.hasImage && !hasLink}>
                <Button kind={item.hasImage || hasLink ? 'secondary' : 'primary'} size="sm" onClick={upload}>
                  {item.hasImage ? 'Replace screenshot' : 'Upload screenshot'}
                </Button>
                <Button kind="secondary" size="sm" onClick={openLink}>
                  {hasLink ? 'Edit link' : 'Link prototype'}
                </Button>
                {hasLink && capture.enabled && (
                  <Button kind="secondary" size="sm" disabled={busy} onClick={() => void capture.onCapture(item.storyId, true)}>
                    {captureLabel}
                  </Button>
                )}
                {item.hasImage && (
                  <Button kind="ghost" size="sm" onClick={() => void onSave(item.storyId, body({ image: null }))}>
                    Remove screenshot
                  </Button>
                )}
              </div>
            )}
          </div>
          <div className={styles.frameFoot}>
            {hasLink ? (
              <a className={styles.open} href={item.prototypeUrl!} target="_blank" rel="noopener noreferrer">
                Open prototype ↗ <span className={styles.muted}>{hostOf(item.prototypeUrl!)}</span>
              </a>
            ) : <span />}
            <a
              className={styles.storyLink}
              href={`/projects/${projectId}/stories?open=${encodeURIComponent(item.key)}`}
              onClick={(e) => {
                e.preventDefault()
                onViewStory(item.key)
              }}
            >
              Story →
            </a>
          </div>
          {captureError && !busy && (
            <p className={styles.error} role="alert">
              {captureError} The link is kept; you can upload a screenshot instead.
            </p>
          )}
          {pictureError && <p className={styles.error}>{pictureError}</p>}
          {(item.work || (work.available && work.onChoose)) && <DesignWork item={item} canEdit={canEdit && work.available && !!work.onChoose} onChoose={work.onChoose ?? (async () => undefined)} />}
          {canEdit && (
            <div className={styles.hiddenPicker}>
              <FileUploaderDropContainer
                innerRef={picker}
                accept={['image/png', 'image/jpeg', 'image/webp']}
                labelText={`Choose a screenshot for ${item.key}`}
                onAddFiles={(_, { addedFiles }) => void choose(addedFiles)}
              />
            </div>
          )}
        </div>

        <div className={`${styles.cell} ${styles.notesCell}`}>
          <h4 className={styles.colHead}>Design notes</h4>
          {canEdit ? (
            <TextArea
              id={`design-notes-${item.key}`}
              labelText={`Design notes for ${item.key}`}
              hideLabel
              rows={10}
              placeholder="Alternatives explored, and why this direction"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={commitNotes}
            />
          ) : (
            <p className={styles.notes}>{item.notes ?? 'No design notes yet.'}</p>
          )}
        </div>
      </div>

      <Modal
        open={linkOpen}
        size="sm"
        modalHeading={hasLink ? `Edit the prototype link for ${item.key}` : `Link the prototype for ${item.key}`}
        primaryButtonText="Save link"
        secondaryButtonText="Cancel"
        primaryButtonDisabled={!linkValid}
        onRequestClose={() => setLinkOpen(false)}
        onRequestSubmit={saveLink}
      >
        <TextInput
          id={`design-link-${item.key}`}
          labelText="Prototype link"
          placeholder="https://"
          value={link}
          invalid={link.trim() !== '' && !linkValid}
          invalidText="Enter a link that starts with http:// or https://."
          onChange={(e) => setLink(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') saveLink()
          }}
        />
        {hasLink && (
          <Button
            kind="ghost"
            size="sm"
            className={styles.removeLink}
            onClick={() => {
              setLinkOpen(false)
              void onSave(item.storyId, body({ prototypeUrl: null }))
            }}
          >
            Remove link
          </Button>
        )}
      </Modal>
    </div>
  )
}

// Presentational: the requirements of the published document as a table of requirement, prototype and design notes.
export function DesignView(props: DesignViewProps) {
  const { state, design, canEdit, saving, savedAt, errorText } = props
  const [decisionsOpen, setDecisionsOpen] = useState(false)
  const [opened, setOpened] = useState<Set<string>>(new Set())
  // Arriving from a story's Design link: that requirement's row opens and is brought into view, once.
  const arrived = useRef<string | null>(null)
  const target = props.openKey && design ? design.items.find((i) => i.key === props.openKey) : undefined
  useEffect(() => {
    if (!target || arrived.current === target.key) return
    arrived.current = target.key
    setOpened((o) => new Set(o).add(target.storyId))
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-testid="design-${target.key}"]`)
      if (!row) return
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      row.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
      row.querySelector<HTMLElement>('h3 button')?.focus({ preventScroll: true })
    })
  }, [target])
  // The rows start closed, unless there is only one. Once, and not when a link asked for a row.
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !design || props.openKey) return
    started.current = true
    setOpened(startOpen(design.items.map((i) => i.storyId)))
  }, [design, props.openKey])
  const toggle = (id: string) => setOpened((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const decisions = design?.decisions
  const hasDecisions = !!decisions && (!!decisions.reasoning || decisions.alternatives.length > 0)
  const withPrototype = design?.items.filter((i) => i.prototypeUrl || i.work).length ?? 0

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <ProjectHeader
          title="Design"
          description={
            design
              ? `${design.items.length} ${design.items.length === 1 ? 'requirement' : 'requirements'}, ${withPrototype} with a prototype. Link each one to its prototype and note the decisions behind it.`
              : 'Each requirement of the published document, with its prototype and the design decisions behind it.'
          }
        />
        {state === 'ready' && canEdit && (
          <p className={styles.saved} role="status">
            <span className={styles.savedDot} data-saving={saving} aria-hidden />
            {saving ? 'Saving…' : savedAt ? `All changes saved at ${savedAt}` : 'All changes saved'}
          </p>
        )}
      </div>
      {errorText && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={errorText} />}
      {state === 'loading' && <LoadingSkeleton label="Loading the design table" shape="list" rows={4} />}
      {state === 'error' && !errorText && <p className={styles.muted}>The design table could not be loaded.</p>}
      {state === 'empty' && (
        <EmptyState title="No requirements yet" message="Publish a requirements document to put its requirements here." action={{ label: 'Go to Requirements', onClick: props.onGoRequirements }} />
      )}
      {state === 'ready' && design && (
        <>
          {hasDecisions && (
            <section className={styles.decisions} aria-label="Decisions from the requirements">
              <h2 className={styles.decisionsTitle}>Decisions from the requirements</h2>
              {decisions.reasoning && <p className={styles.why}>{decisions.reasoning}</p>}
              {decisions.alternatives.length > 0 && (
                <>
                  <div>
                    <Button
                      kind="ghost"
                      size="sm"
                      renderIcon={decisionsOpen ? ChevronUp : ChevronDown}
                      aria-expanded={decisionsOpen}
                      aria-controls="design-decisions"
                      onClick={() => setDecisionsOpen((o) => !o)}
                    >
                      Considered and rejected ({decisions.alternatives.length})
                    </Button>
                  </div>
                  {decisionsOpen && (
                    <div id="design-decisions" className={styles.decisionsBody}>
                      {decisions.alternatives.map((a) => (
                        <p key={a.title} className={styles.why}>
                          <span className={styles.struck}>{a.title}</span> {a.reason}
                        </p>
                      ))}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {design.items.length === 0 ? (
            <p className={styles.muted}>This document has no requirements, only open questions, so there is nothing to design yet.</p>
          ) : (
            <>
              <div className={styles.listTools}>
                <Button kind="ghost" size="sm" onClick={() => setOpened(opened.size === design.items.length ? new Set() : new Set(design.items.map((i) => i.storyId)))}>
                  {opened.size === design.items.length ? 'Collapse all' : 'Expand all'}
                </Button>
              </div>
              <ul className={styles.list} aria-label="Requirements and their prototypes">
                {design.items.map((item) => (
                  <Row key={item.storyId} item={item} projectId={design.projectId} canEdit={canEdit} open={opened.has(item.storyId)} onToggle={() => toggle(item.storyId)} onSave={props.onSave} onViewStory={props.onViewStory} capture={{ enabled: design.captureEnabled, capturing: props.capturing, captureErrors: props.captureErrors, onCapture: props.onCapture }} work={{ available: !!props.workAvailable, onChoose: props.onChooseWork }} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  )
}
