import { Breadcrumb, BreadcrumbItem, Button, ClickableTile, ContentSwitcher, SideNav, SideNavItems, SideNavLink, Switch, Tag, TextInput, Tile } from '@carbon/react'
import { useMemo, useState } from 'react'
import styles from './ApprovalChain.module.scss'

// Converted from the Claude Design prototype "New hire requisition approval" (2026-12-15).
// Sample content only; nothing here is fetched.

type TagType = 'blue' | 'green' | 'warm-gray'
type Provenance = { tagType: TagType; tagLabel: string }
type Fact = { n: number; text: string; source: string; provenance: Provenance; teams: number[]; ask?: boolean }

const LENSES = ['All teams', 'HR', 'IT', 'Finance']
const DOMAINS: [string, number][] = [['Marketing', 3], ['Sales', 7], ['Service', 4], ['HR', 2], ['Finance', 5]]

const FROM_CONFIG: Provenance = { tagType: 'blue', tagLabel: 'From config' }
const CONFIRMED: Provenance = { tagType: 'green', tagLabel: 'Confirmed' }
const INFERRED: Provenance = { tagType: 'warm-gray', tagLabel: 'Inferred' }

function factsFor(verified: boolean): Fact[] {
  return [
    { n: 1, text: 'Hiring manager submits the requisition with position, cost center and worker type.', source: 'Workday BP step 1', provenance: FROM_CONFIG, teams: [0, 1] },
    { n: 2, text: 'HR partner reviews job profile and compensation grade within 2 business days.', source: 'Workday BP step 2 · SLA from HR policy doc', provenance: CONFIRMED, teams: [0, 1] },
    {
      n: 3,
      text: 'Cost center owner approves if the role is budgeted headcount. Contractors skip this step.',
      source: 'Condition on step 3 matches Employee only; no contractor history',
      provenance: verified ? CONFIRMED : INFERRED,
      ask: !verified,
      teams: [0, 1, 3],
    },
    { n: 4, text: 'Approval fires an event to ServiceNow onboarding and Okta provisioning.', source: 'Integration WD-OUT-07', provenance: FROM_CONFIG, teams: [0, 2] },
    { n: 5, text: 'Finance creates a vendor record in NetSuite for 1099 workers.', source: 'NetSuite vendor sync script', provenance: CONFIRMED, teams: [0, 3] },
  ]
}

export function ApprovalChain() {
  const [lens, setLens] = useState(0)
  const [verified, setVerified] = useState(false)

  const facts = useMemo(() => factsFor(verified).filter((f) => f.teams.includes(lens)), [verified, lens])
  const history = [
    ...(verified ? [{ what: 'Step 3 contractor skip confirmed', who: 'You', when: 'just now' }] : []),
    { what: 'Step 2 SLA changed from 3 to 2 business days', who: 'Detected in config', when: 'Sep 18' },
    { what: 'Step 4 integration moved to WD-OUT-07', who: 'Detected in config', when: 'Aug 29' },
    { what: 'Vendor sync behaviour confirmed', who: 'Dana K. · Finance', when: 'Aug 21' },
    { what: 'Page created from Workday BP', who: 'Research agent', when: 'Jul 02' },
  ]

  return (
    <div className={styles.app}>
      <nav className={styles.nav} aria-label="Product">
        <p className={styles.product}>Intelligence</p>
        <SideNav aria-label="Sections" expanded isFixedNav isChildOfHeader={false}>
          <SideNavItems>
            <SideNavLink href="#">Change workspace</SideNavLink>
            <SideNavLink href="#" isActive>Knowledge base</SideNavLink>
            <SideNavLink href="#">Integration graph</SideNavLink>
            <SideNavLink href="#">Review packets (1)</SideNavLink>
          </SideNavItems>
        </SideNav>
        <div className={styles.group}>
          <p className={styles.groupLabel}>Domains</p>
          <ul className={styles.domains}>
            {DOMAINS.map(([name, count]) => (
              <li key={name} className={name === 'HR' ? styles.domainOn : styles.domain}>
                <span className={styles.domainName}>{name}</span>
                <span className={styles.meta}>{count}</span>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <main className={styles.main}>
        <Breadcrumb aria-label="Breadcrumb" noTrailingSlash>
          <BreadcrumbItem href="#">Intelligence</BreadcrumbItem>
          <BreadcrumbItem href="#">Processes</BreadcrumbItem>
          <BreadcrumbItem href="#">HR</BreadcrumbItem>
          <BreadcrumbItem isCurrentPage>Approval chains</BreadcrumbItem>
        </Breadcrumb>

        <div className={styles.titlebar}>
          <div className={styles.titleblock}>
            <h1 className={styles.title}>New hire requisition approval</h1>
            <p className={styles.lede}>Workday business process · 4 steps · last verified against config 12 minutes ago</p>
          </div>
          <div className={styles.lens}>
            <ContentSwitcher selectedIndex={lens} onChange={(e: { index?: number }) => setLens(e.index ?? 0)} size="md">
              {LENSES.map((name) => (
                <Switch key={name} name={name} text={name} />
              ))}
            </ContentSwitcher>
          </div>
        </div>

        <TextInput id="ask" labelText="Ask · scoped to this chain" placeholder="What happens if the hiring manager is also the cost center owner?" />

        <section className={styles.steps} aria-labelledby="how">
          <h2 id="how" className={styles.sectionTitle}>
            How it works today · <span className={styles.lensName}>{LENSES[lens]} lens</span>
          </h2>
          <ol className={styles.stepList}>
            {facts.map((f) => (
              <li key={f.n}>
                <Tile className={f.ask ? styles.stepAsk : styles.step}>
                  <div className={styles.stepRow}>
                    <div className={styles.stepMain}>
                      <span className={styles.stepNum} aria-hidden="true">{f.n}</span>
                      <div className={styles.stepCopy}>
                        <p className={styles.stepText}>{f.text}</p>
                        <p className={styles.meta}>{f.source}</p>
                      </div>
                    </div>
                    <Tag type={f.provenance.tagType} size="md">{f.provenance.tagLabel}</Tag>
                  </div>
                  {f.ask && (
                    <div className={styles.stepActions}>
                      <Button kind="primary" size="sm" onClick={() => setVerified(true)}>Confirm</Button>
                      <Button kind="secondary" size="sm">Correct</Button>
                      <Button kind="secondary" size="sm">Add why</Button>
                    </div>
                  )}
                </Tile>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <aside className={styles.aside} aria-label="Impact and history">
        <ClickableTile className={styles.impact} href="#">
          <p className={styles.impactEyebrow}>Used by open changes</p>
          <p className={styles.impactTitle}>CHG-0142 · Contractor worker type</p>
          <p className={styles.impactBody}>Step 3 is on this change&apos;s critical path.</p>
        </ClickableTile>
        <section className={styles.history} aria-labelledby="hist">
          <h2 id="hist" className={styles.sectionTitle}>Change history</h2>
          <ul className={styles.timeline}>
            {history.map((h) => (
              <li key={h.what} className={styles.event}>
                <span className={styles.dot} aria-hidden="true" />
                <div>
                  <p className={styles.eventWhat}>{h.what}</p>
                  <p className={styles.meta}>{h.who} · {h.when}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  )
}
