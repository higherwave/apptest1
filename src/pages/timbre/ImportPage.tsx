import { useState } from 'react'
import { Button, FileUploaderDropContainer, InlineNotification, ProgressIndicator, ProgressStep, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag } from '@carbon/react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { STARTER_SLOTS, type ImportFile } from '@higherwave/design-rules'
import { ApiRequestError, friendlyMessage, type TimbreImport } from '../../api/client'
import { useMe, useSubmitTimbreImport, useTimbreImport, useTimbreRules, useUploadTimbreImport } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { COMMANDS, contrastNote, howFound, SYSTEM_NAME } from './importText'
import { categoryOf, MAPPINGS, SLOTS, shownText, slotName } from './slotData'
import { TimbreNotFound } from './TimbreNotFound'
import table from '../../components/DataTable.module.scss'
import styles from './Import.module.scss'
import { EmptyNote } from '../../components/EmptyState'

// The import wizard (Harmonic step 2b): pick sources -> review tokens -> component inventory -> slot mapping -> rule modes -> submit version 1 for approval.
// Its first step takes the results file `design-rules import` wrote on the team's machine; the server reads it strictly and keeps it, and every later step
// reviews that import (/settings/apps/import/<id>?step=...). Submitting makes its token values the draft and asks for version approval, owners only.

const STEPS = [
  { key: 'sources', label: 'Sources' },
  { key: 'tokens', label: 'Tokens' },
  { key: 'components', label: 'Elements' },
  { key: 'slots', label: 'Component mapping' },
  { key: 'rules', label: 'Rule modes' },
  { key: 'submit', label: 'Submit' },
] as const
type StepKey = (typeof STEPS)[number]['key']
const MAX_BYTES = 1_000_000
/** The import's results file, in the shape the server kept it (readImportFile). */
const fileOf = (imp: TimbreImport) => imp.file as unknown as ImportFile

// The allowlists of the systems Harmonic knows, from their pinned packs: what a page may import, compared with what the import found.
const packs = import.meta.glob<{ allowed: { name: string }[] }>(['../../../vendor/design-rules/pack/components.json', '../../../vendor/design-rules/starters/shadcn/pack/components.json'], { eager: true, import: 'default' })
const ALLOWED: Record<string, string[]> = {
  carbon: Object.entries(packs).find(([k]) => !k.includes('starters'))?.[1].allowed.map((a) => a.name) ?? [],
  shadcn: Object.entries(packs).find(([k]) => k.includes('starters'))?.[1].allowed.map((a) => a.name) ?? [],
}

export function ImportPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const imp = useTimbreImport(id, !!access)
  const asked = params.get('step') as StepKey | null
  const step: StepKey = !id ? 'sources' : STEPS.some((s) => s.key === asked) ? (asked as StepKey) : 'tokens'
  const at = STEPS.findIndex((s) => s.key === step)
  const go = (key: StepKey) => (id ? setParams({ step: key }, { replace: false }) : undefined)
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  const canEdit = access === 'owner' || access === 'edit'
  const data = imp.data
  return (
    <div className={styles.page}>
      <Link to="/settings/apps?tab=timbre" data-testid="import-back">Back to Harmonic settings</Link>
      <div>
        <h2 className={styles.heading}>Import your design system</h2>
        <p className={styles.intro}>Read your tokens and elements where your code lives, upload the results, check what Harmonic found, and ask for it to be released as your design system.</p>
      </div>
      <ProgressIndicator currentIndex={at} spaceEqually className={styles.progress} data-testid="import-steps">
        {STEPS.map((s, i) => (
          <ProgressStep key={s.key} label={s.label} complete={i < at || data?.status === 'submitted'} disabled={!id && i > 0} onClick={() => (id ? go(s.key) : undefined)} data-testid={`import-step-${s.key}`} />
        ))}
      </ProgressIndicator>
      {imp.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load this import" subtitle={friendlyMessage(imp.error)} />}
      {step === 'sources' && <SourcesStep data={data ?? null} canEdit={canEdit} onUploaded={(next) => navigate(`/settings/apps/import/${next.id}?step=sources`)} />}
      {id && !data && !imp.isError && <SkeletonRegion label="Loading the import"><SkeletonList rows={6} /></SkeletonRegion>}
      {data && step === 'tokens' && <TokensStep data={data} />}
      {data && step === 'components' && <ComponentsStep data={data} />}
      {data && step === 'slots' && <SlotsStep data={data} />}
      {data && step === 'rules' && <RulesStep />}
      {data && step === 'submit' && <SubmitStep data={data} owner={access === 'owner'} />}
      {id && data && (
        <div className={styles.nav}>
          {at > 0 && <Button kind="secondary" size="md" data-testid="import-back" onClick={() => go(STEPS[at - 1].key)}>Back</Button>}
          {at < STEPS.length - 1 && <Button kind="primary" size="md" data-testid="import-next" onClick={() => go(STEPS[at + 1].key)}>Next: {STEPS[at + 1].label.toLowerCase()}</Button>}
        </div>
      )}
    </div>
  )
}

function SourcesStep({ data, canEdit, onUploaded }: { data: TimbreImport | null; canEdit: boolean; onUploaded: (imp: TimbreImport) => void }) {
  const upload = useUploadTimbreImport()
  const [problem, setProblem] = useState<string[] | null>(null)
  const take = async (file: File | undefined) => {
    setProblem(null)
    if (!file) return
    if (file.size > MAX_BYTES) { setProblem(['The file is larger than 1 MB. Import fewer packages or folders at a time.']); return }
    let parsed: unknown
    try { parsed = JSON.parse(await file.text()) } catch { setProblem(['This is not a Harmonic import file (not JSON). Make it with design-rules import.']); return }
    upload.mutate(parsed, {
      onSuccess: (imp) => onUploaded(imp as TimbreImport),
      onError: (err) => setProblem(err instanceof ApiRequestError && Array.isArray(err.extra.problems) ? (err.extra.problems as string[]) : [friendlyMessage(err)]),
    })
  }
  return (
    <section className={styles.section} aria-labelledby="import-sources">
      <h2 id="import-sources" className={styles.heading}>1. Read your design system where it lives</h2>
      <p className={styles.body}>Run this in your app’s folder. It reads your token files and elements on your machine and writes <span className={styles.code}>harmonic-import.json</span>: token values, element names and their import paths, and anything it could not read. No code leaves your machine.</p>
      <dl className={styles.commands}>
        <dt>Harmonic (Carbon)</dt><dd className={styles.codeBlock}>{COMMANDS.carbon}</dd>
        <dt>Tailwind + shadcn/ui</dt><dd className={styles.codeBlock}>{COMMANDS.shadcn}</dd>
        <dt>Your own tokens and package</dt><dd className={styles.codeBlock}>{COMMANDS.dtcg}</dd>
      </dl>
      <p className={styles.meta}>Add <span className={styles.code}>--map primary=--brand-blue</span> when a token goes by a name Harmonic does not know, and <span className={styles.code}>--set radius=0</span> for what your system says by convention. A Tailwind v3 config is JavaScript, so it is never run: point the command at its CSS output instead.</p>
      <h2 className={styles.heading}>2. Upload the file</h2>
      {canEdit ? (
        <FileUploaderDropContainer labelText="Drag harmonic-import.json here or choose it" accept={['.json', 'application/json']} multiple={false} disabled={upload.isPending} onAddFiles={(_e, { addedFiles }) => void take(addedFiles[0])} data-testid="import-upload" />
      ) : (
        <EmptyNote>Owners and editors upload imports.</EmptyNote>
      )}
      {upload.isPending && <p className={styles.meta}>Reading the file…</p>}
      {problem && (
        <InlineNotification hideCloseButton lowContrast kind="error" title="Not imported" subtitle={problem.length > 1 ? `${problem[0]} (and ${problem.length - 1} more)` : problem[0]} data-testid="import-refused" />
      )}
      {data && (
        <div className={styles.section} data-testid="import-read">
          <h2 className={styles.heading}>What it read</h2>
          <ul className={styles.list}>
            {fileOf(data).tokens && <li className={styles.listItem}><span>Tokens from {fileOf(data).tokens!.files.join(', ')}</span><span className={styles.meta}>{data.tokenCount} core tokens found</span></li>}
            {fileOf(data).components.map((c) => <li key={c.from} className={styles.listItem}><span className={styles.code}>{c.from}</span><span className={styles.meta}>{c.items.length} exports</span></li>)}
          </ul>
          <p className={styles.body}>{data.system ? `Recognised as ${SYSTEM_NAME(data.system)}: its component mappings are offered.` : 'Not a system Harmonic knows yet: its components are not mapped.'}</p>
          {data.fileProblems.length > 0 && <Problems title="Fix before submitting" items={data.fileProblems} />}
        </div>
      )}
    </section>
  )
}

function Swatch({ value }: { value: string }) {
  return (
    <svg className={styles.swatch} viewBox="0 0 24 24" aria-hidden focusable="false">
      <rect x="0.5" y="0.5" width="23" height="23" rx="4" fill={value} stroke="currentColor" strokeOpacity="0.35" />
    </svg>
  )
}
const isColour = (v: string) => /^#[0-9a-f]{3,8}$/i.test(v)

function Problems({ title, items }: { title: string; items: string[] }) {
  return (
    <div className={styles.problems} data-testid="import-problems">
      <h3 className={styles.subheading}>{title}</h3>
      <ul className={styles.bullets}>{items.map((p) => <li key={p}>{p}</li>)}</ul>
    </div>
  )
}

function TokensStep({ data }: { data: TimbreImport }) {
  const failing = data.contrast.filter((c) => !c.pass)
  const notes = fileOf(data).tokens?.notes ?? []
  return (
    <section className={styles.section} aria-labelledby="import-tokens">
      <h2 id="import-tokens" className={styles.heading}>Tokens</h2>
      <p className={styles.body}>Each of Harmonic’s core tokens as your files define it. Submitting makes these the draft; a token your files do not have keeps the core value.</p>
      <TableContainer className={`${table.table} ${table.compact} ${styles.table}`}>
        <Table size="md" aria-label="Imported tokens" data-testid="import-tokens">
          <TableHead>
            <TableRow>
              <TableHeader>Token</TableHeader>
              <TableHeader>Imported</TableHeader>
              <TableHeader>Where it came from</TableHeader>
              <TableHeader>Draft now</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {data.tokens.map((t) => (
              <TableRow key={t.id} data-testid={`import-token-${t.id}`}>
                <TableCell>{t.name}</TableCell>
                <TableCell><span className={styles.value}>{isColour(t.value) && <Swatch value={t.value} />}<span className={styles.code}>{t.value}</span>{t.refused ? <Tag type="red" size="sm">Refused</Tag> : t.changes ? <Tag type="blue" size="sm">Changes</Tag> : null}</span>{t.refused && <span className={styles.meta}>{t.refused}</span>}</TableCell>
                <TableCell>{howFound(t.how, t.from)}</TableCell>
                <TableCell><span className={styles.value}>{isColour(t.current) && <Swatch value={t.current} />}<span className={styles.code}>{t.current}</span></span></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <InlineNotification kind={failing.length ? 'warning' : 'success'} lowContrast hideCloseButton className={styles.notice} data-testid="import-contrast"
        title={failing.length ? `${failing.length} of ${data.contrast.length} colour pairs miss WCAG 2 AA` : `All ${data.contrast.length} colour pairs meet WCAG 2 AA`}
        subtitle={contrastNote(fileOf(data).system, failing.length > 0)} />
      {failing.length > 0 && <Problems title="Not readable together" items={failing.map((c) => `${c.label}: ${c.ratio} to 1, needs ${c.needs}`)} />}
      <ChartNotice checks={data.chartChecks} />
      {notes.length > 0 && (
        <div className={styles.notes}>
          <h3 className={styles.subheading}>Good to know</h3>
          <ul className={styles.bullets}>{notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}
    </section>
  )
}

// Chart colours: errors stop a submit (they are in the blockers too); notes are said and allowed.
function ChartNotice({ checks }: { checks: TimbreImport['chartChecks'] }) {
  const errors = checks.filter((c) => !c.pass && c.level === 'error')
  const notes = checks.filter((c) => !c.pass && c.level === 'warning')
  return (
    <>
      <InlineNotification kind={errors.length ? 'error' : 'success'} lowContrast hideCloseButton className={styles.notice} data-testid="import-chart"
        title={errors.length ? `${errors.length} chart colour ${errors.length === 1 ? 'check fails' : 'checks fail'}` : 'Chart colours pass every check that blocks a release'}
        subtitle={errors.length
          ? 'Series marks need 3 to 1 against the page and neighbouring series must stay apart for colour-blind readers. Harmonic will not release them until they are fixed.'
          : notes.length ? `${notes.length} to note: allowed, because every chart carries a legend, labels and a table.` : 'Nothing to note.'} />
      {errors.length > 0 && <Problems title="Chart colours to fix" items={errors.map((c) => `${c.label}: ${c.detail}`)} />}
      {notes.length > 0 && (
        <div className={styles.notes} data-testid="import-chart-notes">
          <h3 className={styles.subheading}>Chart colours to note</h3>
          <ul className={styles.bullets}>{notes.map((c) => <li key={c.id}>{c.label}: {c.detail}</li>)}</ul>
        </div>
      )}
    </>
  )
}

function ComponentsStep({ data }: { data: TimbreImport }) {
  const inventories = fileOf(data).components
  const allowed = data.system ? ALLOWED[data.system] : null
  const offered = new Set(inventories.flatMap((c) => c.items.filter((i) => i.kind === 'component').map((i) => i.name)))
  const missing = allowed ? allowed.filter((n) => !offered.has(n)) : []
  const used = allowed ? allowed.filter((n) => offered.has(n)).length : 0
  return (
    <section className={styles.section} aria-labelledby="import-components">
      <h2 id="import-components" className={styles.heading}>Elements</h2>
      {inventories.length === 0 ? (
        <EmptyNote>This import read no components. Run the command with <span className={styles.code}>--package</span> or <span className={styles.code}>--folder</span> to list them.</EmptyNote>
      ) : (
        <ul className={styles.list} data-testid="import-inventories">
          {inventories.map((c) => (
            <li key={c.from} className={styles.listItem}>
              <span className={styles.code}>{c.from}</span>
              <span className={styles.meta}>{c.items.filter((i) => i.kind === 'component').length} elements{c.items.some((i) => i.status === 'preview') ? `, ${c.items.filter((i) => i.status === 'preview').length} in preview` : ''}</span>
              {c.problems.length ? <Tag type="red" size="sm">{c.problems.length === 1 ? '1 problem' : `${c.problems.length} problems`}</Tag> : <Tag type="green" size="sm">Read cleanly</Tag>}
            </li>
          ))}
        </ul>
      )}
      {allowed ? (
        <div className={styles.facts} data-testid="import-allowlist">
          <p className={styles.body}>{SYSTEM_NAME(data.system)}’s allowlist names {allowed.length} components pages may use; {used} of them are in what was read.</p>
          {missing.length > 0 ? <Problems title="In the allowlist but not found" items={missing} /> : <p className={styles.body}>Every allowed element was found.</p>}
        </div>
      ) : (
        <p className={styles.body}>Harmonic does not know this system’s allowlist yet; the elements are kept with the import for when its components are mapped.</p>
      )}
    </section>
  )
}

function SlotsStep({ data }: { data: TimbreImport }) {
  const system = data.system === 'carbon' || data.system === 'shadcn' ? data.system : null
  const mappings = system ? MAPPINGS[system] : null
  return (
    <section className={styles.section} aria-labelledby="import-slots">
      <h2 id="import-slots" className={styles.heading}>Component mapping</h2>
      <p className={styles.body}>{mappings ? `The ${STARTER_SLOTS.length} components and how ${SYSTEM_NAME(system)} builds each one. Open one to see it drawn.` : `The ${STARTER_SLOTS.length} components are not mapped for this system yet. Mapping your own elements to them comes in a later release.`}</p>
      <TableContainer className={`${table.table} ${table.compact} ${styles.table}`}>
        <Table size="md" aria-label="Component mapping" data-testid="import-slots">
          <TableHead>
            <TableRow>
              <TableHeader>Component</TableHeader>
              <TableHeader>Job</TableHeader>
              <TableHeader>Fit</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {SLOTS.map((s) => {
              const m = mappings?.get(s.id)
              return (
                <TableRow key={s.id}>
                  <TableCell>{m && system ? <Link to={`/timbre/system?slot=${s.id}&system=${system}`}>{slotName(s.id)}</Link> : slotName(s.id)}<span className={styles.meta}> · {categoryOf(s.id)}</span></TableCell>
                  <TableCell>{shownText(s.job)}</TableCell>
                  <TableCell>{!m ? <Tag type="gray" size="sm">Not mapped yet</Tag> : m.gaps.length ? <Tag type="warm-gray" size="sm">{m.gaps.length === 1 ? '1 gap' : `${m.gaps.length} gaps`}</Tag> : <Tag type="green" size="sm">Full fit</Tag>}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </section>
  )
}

function RulesStep() {
  const rules = useTimbreRules()
  return (
    <section className={styles.section} aria-labelledby="import-rules">
      <h2 id="import-rules" className={styles.heading}>Rule modes</h2>
      <p className={styles.body}>Every rule starts in warn for an imported system: findings are reported and nothing fails. Promoting a rule to enforce takes one approval, and comes with checks in your CI.</p>
      {!rules.data ? (
        <SkeletonRegion label="Loading rules"><SkeletonList rows={6} /></SkeletonRegion>
      ) : (
        <ul className={styles.list} data-testid="import-rules">
          {rules.data.rules.map((r) => (
            <li key={r.id} className={styles.listItem}>
              <span>{r.title}</span>
              <span className={styles.meta}>{r.appliesTo}</span>
              <Tag type="warm-gray" size="sm">Warn</Tag>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function SubmitStep({ data, owner }: { data: TimbreImport; owner: boolean }) {
  const submit = useSubmitTimbreImport()
  const navigate = useNavigate()
  const changes = data.tokens.filter((t) => t.changes).length
  if (data.status === 'submitted') {
    return (
      <section className={styles.section} aria-labelledby="import-submit" data-testid="import-submitted">
        <h2 id="import-submit" className={styles.heading}>Submitted</h2>
        <p className={styles.body}>Its token values are the draft, and the version is waiting for approval. The stakeholders who approve design system versions have been asked.</p>
        <div className={styles.nav}><Button kind="primary" size="md" onClick={() => navigate('/timbre/system')}>Open the design system</Button></div>
      </section>
    )
  }
  return (
    <section className={styles.section} aria-labelledby="import-submit">
      <h2 id="import-submit" className={styles.heading}>Submit for approval</h2>
      <p className={styles.body}>Submitting makes this import the draft: {changes === 1 ? '1 token changes' : `${changes} tokens change`}, and any token your files do not define goes back to the core value. Then the version is asked for, and the stakeholders who approve design system versions decide.</p>
      {data.blockers.length > 0 ? (
        <Problems title="Fix these first" items={data.blockers} />
      ) : (
        <p className={styles.body} data-testid="import-ready">Nothing needs fixing by hand.</p>
      )}
      {submit.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not submitted" subtitle={friendlyMessage(submit.error)} data-testid="import-submit-error" />}
      {owner ? (
        <div className={styles.nav}><Button kind="primary" size="md" disabled={data.blockers.length > 0 || submit.isPending} data-testid="import-submit" onClick={() => submit.mutate(data.id)}>Submit for approval</Button></div>
      ) : (
        <EmptyNote>Only an owner submits a design system for approval.</EmptyNote>
      )}
    </section>
  )
}
