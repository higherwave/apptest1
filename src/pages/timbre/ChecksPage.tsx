import { Fragment, useState } from 'react'
import {
  Button, InlineLoading, InlineNotification, Modal, Table, TableBody, TableCell, TableContainer, TableExpandHeader, TableExpandRow, TableExpandedRow, TableHead,
  TableHeader, TableRow, Tag, TextInput, Select, SelectItem,
} from '@carbon/react'
import { CardAccordion } from '../../components/CardAccordion'
import { friendlyMessage, type TimbreCiRun, type TimbreRepoToken } from '../../api/client'
import { useCreateTimbreRepoToken, useMe, useRemoveRevokedTimbreRepoToken, useRevokeTimbreRepoToken, useTimbreRepos, useTimbreRun, useTimbreRuns } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { ago } from '../../resume/recent'
import { DesignSystemHeader } from './DesignSystemHeader'
import { TimbreNotFound } from './TimbreNotFound'
import table from '../../components/DataTable.module.scss'
import styles from './Timbre.module.scss'
import { EmptyNote } from '../../components/EmptyState'

// Checks (Harmonic step 3, task 6): what a team's repos sent from CI, by the design-rules check run against the committed rule pack. A run carries rule ids,
// file paths, line numbers and counts only (the repo never sends code), so this page shows where a finding is, never the code itself. An owner connects
// a repo by making its token here; the token is shown once.
const where = (r: TimbreCiRun) => [r.pullRequest ? `Pull request #${r.pullRequest}` : null, r.branch].filter(Boolean).join(' · ') || 'Not given'
// A repo picks its design system when it is connected (decided 2026-12-11); none chosen means the workspace's own.
const SYSTEMS = { '': "The workspace's design system", carbon: 'Harmonic', shadcn: 'The shadcn/ui starter' } as const
const lines = (l: number[]) => (l.length ? `${l.length === 1 ? 'line' : 'lines'} ${l.join(', ')}` : '')

function ConnectDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateTimbreRepoToken()
  const [repo, setRepo] = useState('')
  const [system, setSystem] = useState<'' | 'carbon' | 'shadcn'>('')
  const [made, setMade] = useState<(TimbreRepoToken & { token: string }) | null>(null)
  const [copied, setCopied] = useState(false)
  if (made) {
    return (
      <Modal open size="md" modalLabel="Connect a repo" modalHeading={`${made.repo} is connected`} passiveModal onRequestClose={onClose}>
        <div className={styles.connect} data-testid="repo-token-made">
          <p className={styles.connectText}>Copy the token now. It is not shown again; if it is lost, make a new one and revoke this one.</p>
          <div className={styles.tokenRow}>
            <TextInput id="repo-token" labelText="Repo token" value={made.token} readOnly data-testid="repo-token-value" />
            <Button kind="tertiary" size="md" data-testid="repo-token-copy" onClick={() => navigator.clipboard?.writeText(made.token).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
          <ol className={styles.steps}>
            <li>In the repo on GitHub, under Settings, Secrets and variables, Actions: add the secret <strong>DESIGN_RULES_TOKEN</strong> with this token, and the variable <strong>HARMONIC_URL</strong> with <strong>{window.location.origin}</strong>.</li>
            <li>In the repo, run <strong>design-rules init</strong>, then <strong>design-rules pull</strong> with the same two settings, and commit what they write.</li>
            <li>Open a pull request. Its check runs in CI and the results show here.</li>
          </ol>
        </div>
      </Modal>
    )
  }
  return (
    <Modal
      open
      size="sm"
      modalLabel="Checks"
      modalHeading="Connect a repo"
      primaryButtonText={create.isPending ? 'Making the token…' : 'Make a token'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={create.isPending || !repo.trim()}
      onRequestSubmit={async () => {
        try {
          setMade((await create.mutateAsync({ repo: repo.trim(), system: system || null })) as TimbreRepoToken & { token: string })
        } catch {
          /* shown below */
        }
      }}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
    >
      <p className={styles.connectText}>The repo gets a token that lets it do two things: download its rule pack, and send the results of its checks. It cannot read anything else.</p>
      <TextInput id="repo-name" labelText="Repo" helperText="As GitHub names it: owner/name" placeholder="acme/storefront" value={repo} onChange={(e) => setRepo(e.target.value)} data-testid="repo-name" />
      <div className={styles.connectField}>
        <Select id="repo-system" labelText="Design system" helperText="The rules the repo downloads are this system's." value={system} onChange={(e) => setSystem(e.target.value as typeof system)} data-testid="repo-system">
          {(Object.keys(SYSTEMS) as (keyof typeof SYSTEMS)[]).map((k) => <SelectItem key={k} value={k} text={SYSTEMS[k]} />)}
        </Select>
      </div>
      {create.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not connected" subtitle={friendlyMessage(create.error)} />}
    </Modal>
  )
}

function RunFindings({ id }: { id: string }) {
  const run = useTimbreRun(id)
  if (run.isError) return <p className={styles.itemText}>{friendlyMessage(run.error)}</p>
  if (!run.data) return <InlineLoading description="Loading the findings" />
  const d = run.data
  if (!d.rules.length) return <p className={styles.itemText} data-testid={`run-findings-${id}`}>No findings: every file passed every rule.</p>
  return (
    <div className={styles.findings} data-testid={`run-findings-${id}`}>
      {d.rules.map((r) => (
        <section key={r.rule} aria-label={r.title} className={styles.finding}>
          <div className={styles.itemHead}>
            <h4 className={styles.itemName}>{r.title}</h4>
            <Tag type={r.mode === 'enforce' ? 'red' : 'warm-gray'} size="sm">{r.mode === 'enforce' ? 'Enforced' : 'Warned'}</Tag>
            <span className={styles.itemText}>{r.count === 1 ? '1 finding' : `${r.count} findings`}</span>
          </div>
          <ul className={styles.findingFiles}>
            {r.files.map((f) => <li key={f.file}><span className={styles.filePath}>{f.file}</span>{f.lines.length ? `, ${lines(f.lines)}` : ''}</li>)}
          </ul>
        </section>
      ))}
      {d.truncated && <p className={styles.itemText}>The repo sent more findings than are kept; the first 2,000 are listed.</p>}
    </div>
  )
}

export function ChecksPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const repos = useTimbreRepos()
  const runs = useTimbreRuns()
  const revoke = useRevokeTimbreRepoToken()
  const removeRevoked = useRemoveRevokedTimbreRepoToken()
  const [connecting, setConnecting] = useState(false)
  const [revoking, setRevoking] = useState<TimbreRepoToken | null>(null)
  const [open, setOpen] = useState<string[]>([])
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  const isOwner = access === 'owner'
  const live = repos.data?.repos.filter((r) => !r.revokedAt) ?? []
  return (
    <div className={styles.page}>
      <DesignSystemHeader />
      <p className={styles.intro}>
        What your repos' pull requests found, from the design-rules check in CI against the rules on the Rules tab. A repo sends where each finding is (the rule, the file, the line), never the code itself.
      </p>

      <section aria-labelledby="checks-repos" className={styles.group} data-testid="checks-repos">
        <div className={styles.filterBar}>
          <h3 id="checks-repos" className={styles.groupTitle}>Repos</h3>
          {isOwner && <Button kind="tertiary" size="sm" data-testid="repo-connect" onClick={() => setConnecting(true)}>Connect a repo</Button>}
        </div>
        {repos.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(repos.error)} />}
        {removeRevoked.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not removed" subtitle={friendlyMessage(removeRevoked.error)} />}
        {!repos.data && !repos.isError && <SkeletonRegion label="Loading the repos"><SkeletonCard lines={2} /></SkeletonRegion>}
        {repos.data && !repos.data.repos.length && (
          <EmptyNote testId="repos-none">{isOwner ? 'No repo is connected yet. Connect one, and its pull requests are checked against your rules.' : 'No repo is connected yet. An owner connects them.'}</EmptyNote>
        )}
        {repos.data && repos.data.repos.length > 0 && (
          <ul className={styles.rules}>
            {repos.data.repos.map((r) => (
              <li key={r.id} className={styles.item} data-testid={`repo-${r.repo}`}>
                <div>
                  <div className={styles.itemHead}>
                    <h4 className={styles.itemName}>{r.repo}</h4>
                    {r.revokedAt && <Tag type="gray" size="sm">Revoked</Tag>}
                  </div>
                  <p className={styles.itemText}>
                    {`${r.system ? `${SYSTEMS[r.system]}. ` : ''}Token ending ${r.hint}, made ${ago(new Date(r.createdAt).getTime())}${r.createdBy ? ` by ${r.createdBy}` : ''}. `}
                    {r.revokedAt ? `Revoked ${ago(new Date(r.revokedAt).getTime())}.` : r.lastUsedAt ? `Last used ${ago(new Date(r.lastUsedAt).getTime())}.` : 'Not used yet.'}
                  </p>
                </div>
                {isOwner && !r.revokedAt && (
                  <div className={styles.controlActions}>
                    <Button kind="ghost" size="sm" data-testid={`repo-revoke-${r.repo}`} onClick={() => setRevoking(r)}>Revoke</Button>
                  </div>
                )}
                {isOwner && r.revokedAt && (
                  <div className={styles.controlActions}>
                    <Button kind="ghost" size="sm" data-testid={`repo-remove-${r.repo}`} disabled={removeRevoked.isPending} onClick={() => removeRevoked.mutate(r.id)}>Remove from list</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <CardAccordion title="Pages behind a sign-in" summary="How your own CI checks pages that need a login" testId="checks-signed-in">
        <p className={styles.itemText}>
          Harmonic cannot sign in to your product, and should not. Your own CI opens these pages with a read-only test account and sends only what it read: colors, sizes and whether things have names. Harmonic never receives page words, the page address, or the account. The page is listed on Logs and monitors under the name you give it, marked Run by CI.
        </p>
        <ol className={styles.steps} data-testid="signed-in-steps">
          <li>Use a repo connected above. The same token works; it is the one in the <strong>DESIGN_RULES_TOKEN</strong> secret.</li>
          <li>Make a <strong>read-only test account</strong> in your product: view access only, no real customer data. Keep its sign-in details in the repo's secret store, never in the repo.</li>
          <li>In the repo, add <strong>design-rules.monitor.json</strong>: a <strong>pages</strong> list, each with a <strong>name</strong> (what Harmonic shows), a <strong>url</strong> and a <strong>width</strong> (1280 or 1024), and a <strong>login</strong> path to your sign-in script. Add <strong>"dark": true</strong> to a page to read it in the dark theme too (the browser asks for dark and the page gets a dark class); it shows as a second page, held to the dark theme.</li>
          <li>Write that script as a file whose default export is <strong>async ({'{ page, env }'}) =&gt; {'{ … }'}</strong>. It signs in with the test account, read from <strong>env</strong>. The command never reads, prints or sends those details.</li>
          <li>Add <strong>puppeteer</strong> to the repo (or <strong>puppeteer-core</strong> with <strong>CHROME_PATH</strong>), then in CI run <strong>design-rules monitor</strong> with <strong>DESIGN_RULES_TOKEN</strong>, the test account's details and <strong>HARMONIC_URL</strong> ({window.location.origin}) set. Run it on a schedule or after each deploy. Try it first with <strong>design-rules monitor --dry-run</strong>: it reads the pages and sends nothing.</li>
          <li>A page the runner was sent away from (a redirect to a sign-in page) is not reported, so it never looks clean. A page not reported for over a week shows as <strong>Not reported</strong> and counts as not checked in the weekly report.</li>
        </ol>
      </CardAccordion>

      <section aria-labelledby="checks-runs" className={styles.group} data-testid="checks-runs">
        <h3 id="checks-runs" className={styles.groupTitle}>Recent runs</h3>
        {runs.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(runs.error)} />}
        {!runs.data && !runs.isError && <SkeletonRegion label="Loading the runs"><SkeletonCard lines={3} /></SkeletonRegion>}
        {runs.data && !runs.data.runs.length && (
          <EmptyNote testId="runs-none">{live.length ? 'No runs yet. The next pull request in a connected repo shows here.' : 'No runs yet. Connect a repo first.'}</EmptyNote>
        )}
        {runs.data && runs.data.runs.length > 0 && (
          <TableContainer className={`${table.table} ${table.compact}`}>
            <Table aria-label="Recent runs" size="md">
              <TableHead>
                <TableRow>
                  <TableExpandHeader aria-label="Findings" />
                  <TableHeader>Result</TableHeader>
                  <TableHeader>Repo</TableHeader>
                  <TableHeader>Where</TableHeader>
                  <TableHeader>Commit</TableHeader>
                  <TableHeader className={table.end}>Enforced</TableHeader>
                  <TableHeader className={table.end}>Warned</TableHeader>
                  <TableHeader className={table.end}>Files</TableHeader>
                  <TableHeader>Received</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {runs.data.runs.map((r) => {
                  const isOpen = open.includes(r.id)
                  return (
                    <Fragment key={r.id}>
                      <TableExpandRow
                        isExpanded={isOpen}
                        aria-label={`${isOpen ? 'Hide' : 'Show'} the findings for ${r.repo}, ${where(r)}`}
                        onExpand={() => setOpen((x) => (isOpen ? x.filter((y) => y !== r.id) : [...x, r.id]))}
                        data-testid={`run-${r.id}`}
                        data-pass={r.pass ? 'true' : 'false'}
                      >
                        <TableCell><Tag type={r.pass ? 'green' : 'red'} size="sm">{r.pass ? 'Passed' : 'Failed'}</Tag></TableCell>
                        <TableCell>{r.repo}</TableCell>
                        <TableCell>{where(r)}</TableCell>
                        <TableCell>{r.commit ? r.commit.slice(0, 7) : '—'}</TableCell>
                        <TableCell className={table.end}>{r.enforced}</TableCell>
                        <TableCell className={table.end}>{r.warned}</TableCell>
                        <TableCell className={table.end}>{r.files}</TableCell>
                        <TableCell>{ago(new Date(r.receivedAt).getTime())}</TableCell>
                      </TableExpandRow>
                      {isOpen && <TableExpandedRow colSpan={9}><RunFindings id={r.id} /></TableExpandedRow>}
                    </Fragment>
                  )
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </section>

      {connecting && <ConnectDialog onClose={() => setConnecting(false)} />}
      {revoking && (
        <Modal
          open
          danger alert
          size="sm"
          modalLabel="Checks"
          modalHeading={`Revoke the token for ${revoking.repo}?`}
          primaryButtonText={revoke.isPending ? 'Revoking…' : 'Revoke'}
          secondaryButtonText="Cancel"
          primaryButtonDisabled={revoke.isPending}
          onRequestSubmit={() => revoke.mutate(revoking.id, { onSuccess: () => setRevoking(null) })}
          onRequestClose={() => setRevoking(null)}
          onSecondarySubmit={() => setRevoking(null)}
        >
          <p className={styles.connectText}>The repo can no longer download its pack or send results, at once. Its past runs stay here. It shows as revoked for 30 days (an owner can remove it from the list sooner). To connect it again, make a new token.</p>
          {revoke.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not revoked" subtitle={friendlyMessage(revoke.error)} />}
        </Modal>
      )}
    </div>
  )
}
