import { useState } from 'react'
import { Button, Checkbox, InlineNotification, Modal, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { friendlyMessage, type ApprovalSettings } from '../../api/client'
import { useApprovalSettings, useSetStageReviewers } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import table from '../../components/DataTable.module.scss'
import styles from './DesignSystemApprovals.module.scss'
import { T } from '../../../shared/terms.mjs'

type Stage = ApprovalSettings['stages'][number]

// Settings, User Access, Approvals: who approves each stage of a Harmonic design system version, or of a rule moved to enforce (slice A5). Every stage is asked at once and needs one answer from
// one of its approvers or backups; asking is refused while a stage has nobody. The stages and answers come from Harmonic; owners choose only the people.
// The same card serves rules moved to enforce (step 3, 2026-12-11): one Engineering stage, its own approvers.
const KINDS = {
  design_system_version: {
    prefix: 'ds',
    title: 'Design system versions',
    description: `Every Harmonic release and restore is asked of these stages at once. Each needs one answer from ${T.a('approver')} or ${T.a('backup')}; the version is released when every stage approves.`,
  },
  design_rule_mode: {
    prefix: 'rm',
    title: 'Rules moved to enforce',
    description: `Moving a code rule to enforce makes its findings fail a team's pull requests, so one Engineering ${T.approver} says yes first. Relaxing a rule needs no approval, only a reason.`,
  },
  work_production: {
    prefix: 'wp',
    title: 'Designs for production',
    description: `A final design in Current work can be sent for production approval: is it approved for this release? One Product stage; one answer from ${T.a('approver')} or ${T.a('backup')} decides. Optional for now.`,
  },
  work_gallery: {
    prefix: 'wg',
    title: 'Designs for the gallery',
    description: `A final design can be sent for gallery approval: should it become a team-wide, reusable pattern? One Design leadership stage; approving adds the design to the Prototype gallery.`,
  },
} as const

export function DesignSystemApprovals({ type = 'design_system_version' }: { type?: keyof typeof KINDS }) {
  const TYPE = type
  const kind = KINDS[type]
  const settings = useApprovalSettings(TYPE)
  const save = useSetStageReviewers(TYPE)
  const [editing, setEditing] = useState<Stage | null>(null)
  const [approvers, setApprovers] = useState<string[]>([])
  const [backups, setBackups] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  if (settings.isError) return <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(settings.error)} />
  if (!settings.data) return <SkeletonRegion label={`Loading ${kind.title.toLowerCase()}`}><SkeletonList rows={3} /></SkeletonRegion>
  const s = settings.data
  const name = new Map(s.people.map((p) => [p.userId, p.name]))
  const names = (ids: string[]) => ids.map((id) => name.get(id) ?? 'Someone who has left').join(', ')
  const workspace = (st: Stage) => st.reviewers.find((r) => r.teamId === null) ?? { teamId: null, approvers: [], backups: [] }
  const open = (st: Stage) => {
    save.reset()
    setNotice(null)
    setApprovers(workspace(st).approvers)
    setBackups(workspace(st).backups)
    setEditing(st)
  }
  const toggle = (list: string[], set: (v: string[]) => void, id: string, on: boolean) => set(on ? [...list, id] : list.filter((x) => x !== id))
  const people = s.people.filter((p) => !p.external)

  return (
    <section className={styles.section} aria-labelledby={`${kind.prefix}-approvals-title`} data-testid={`${kind.prefix}-approvals`}>
      <TableContainer
        className={table.table}
        title={<span id={`${kind.prefix}-approvals-title`}>{kind.title}</span>}
        description={kind.description}
      >
        <Table size="lg">
          <TableHead>
            <TableRow>
              <TableHeader>Stage</TableHeader>
              <TableHeader>{T.Approvers}</TableHeader>
              <TableHeader>{T.Backups}</TableHeader>
              <TableHeader>Actions</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {s.stages.map((st) => {
              const w = workspace(st)
              return (
                <TableRow key={st.key} data-testid={`${kind.prefix}-stage-${st.key}`}>
                  <TableCell>{st.name}</TableCell>
                  <TableCell>{w.approvers.length ? names(w.approvers) : <Tag type="red" size="sm">No {T.approver}</Tag>}</TableCell>
                  <TableCell>{w.backups.length ? names(w.backups) : 'None'}</TableCell>
                  <TableCell><Button kind="ghost" size="sm" data-testid={`${kind.prefix}-edit-${st.key}`} onClick={() => open(st)}>Edit</Button></TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>
      {notice && <InlineNotification lowContrast kind="success" title={notice} onCloseButtonClick={() => setNotice(null)} />}
      <Modal
        open={!!editing}
        size="md"
        modalHeading={editing ? `${editing.name}: who approves` : ''}
        modalLabel={kind.title}
        primaryButtonText={save.isPending ? 'Saving…' : 'Save'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={save.isPending || (backups.length > 0 && approvers.length === 0)}
        onRequestSubmit={async () => {
          if (!editing) return
          try {
            await save.mutateAsync({ stage: editing.key, teamId: null, approvers, backups })
            setNotice(`${editing.name} saved.`)
            setEditing(null)
          } catch {
            /* shown below */
          }
        }}
        onRequestClose={() => setEditing(null)}
        onSecondarySubmit={() => setEditing(null)}
      >
        <div className={styles.columns}>
          <fieldset className={styles.list}>
            <legend className={styles.legend}>{T.Approvers}</legend>
            {people.map((p) => (
              <Checkbox key={p.userId} id={`${kind.prefix}-approver-${p.userId}`} labelText={p.name} checked={approvers.includes(p.userId)} disabled={backups.includes(p.userId)} onChange={(_, { checked }) => toggle(approvers, setApprovers, p.userId, checked)} />
            ))}
          </fieldset>
          <fieldset className={styles.list}>
            <legend className={styles.legend}>{T.Backups}</legend>
            {people.map((p) => (
              <Checkbox key={p.userId} id={`${kind.prefix}-backup-${p.userId}`} labelText={p.name} checked={backups.includes(p.userId)} disabled={approvers.includes(p.userId)} onChange={(_, { checked }) => toggle(backups, setBackups, p.userId, checked)} />
            ))}
          </fieldset>
        </div>
        <p className={styles.hint}>{`${T.A('backup')} is asked only when every ${T.approver} of the stage is away.`}</p>
        {save.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(save.error)} />}
      </Modal>
    </section>
  )
}
