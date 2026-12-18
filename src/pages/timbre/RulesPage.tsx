import { useState } from 'react'
import { StatusTag } from '../../components/StatusTag'
import { Button, InlineNotification, Modal, Tab, TabList, TabPanel, TabPanels, Tabs, Tag, Toggle } from '@carbon/react'
import { useSearchParams } from 'react-router-dom'
import { CodeRulesPanel } from './CodeRulesPanel'
import { friendlyMessage, type TimbreCustomRule } from '../../api/client'
import { useDeleteTimbreException, useDeleteTimbreRule, useMe, useTimbreRules, useUpdateTimbreRule } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { DesignSystemHeader } from './DesignSystemHeader'
import { RuleForm } from './RuleForm'
import { TimbreNotFound } from './TimbreNotFound'
import styles from './Timbre.module.scss'

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
const sevTag = (s: string) => <StatusTag kind={s === 'error' ? 'error' : 'warning'} size="sm">{s === 'error' ? 'Error' : 'Warning'}</StatusTag>
const summary = (r: TimbreCustomRule, title: string) => `${title}${Object.values(r.params).length ? ': ' + Object.values(r.params).map((v) => (Array.isArray(v) ? v.join(', ') : String(v))).join('; ') : ''}`

// The rules: the core pack (read only, the same for every team) and an owner's own, built from templates. A rule flags pages; it never stops a release. Exceptions set one rule aside for one prototype until a date.
export function RulesPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const rules = useTimbreRules(!!access)
  const update = useUpdateTimbreRule()
  const remove = useDeleteTimbreRule()
  const endException = useDeleteTimbreException()
  const [form, setForm] = useState<{ rule?: TimbreCustomRule } | null>(null)
  const [removing, setRemoving] = useState<TimbreCustomRule | null>(null)
  const [params, setParams] = useSearchParams()
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  const isOwner = access === 'owner'
  const data = rules.data
  const titleOf = (ref: string) => data?.rules.find((r) => r.id === ref)?.title ?? data?.custom.find((c) => `custom:${c.id}` === ref)?.name ?? ref
  return (
    <div className={styles.page}>
      <DesignSystemHeader />
      {/* Two kinds of rules (step 3, 2026-12-11): prototype checks flag a rendered page and never stop a release; code checks run in a team's CI, each in a mode. */}
      <Tabs selectedIndex={params.get('tab') === 'code' ? 1 : 0} onChange={({ selectedIndex }) => setParams(selectedIndex === 1 ? { tab: 'code' } : {}, { replace: true })}>
        <TabList aria-label="Kinds of rules" className={styles.ruleTabs}>
          <Tab data-testid="rules-tab-prototype">Prototype checks</Tab>
          <Tab data-testid="rules-tab-code">Code checks</Tab>
        </TabList>
        <TabPanels>
          <TabPanel className={styles.rulePanel}>
      <p className={styles.intro}>What every prototype is checked against: Harmonic's core rules, which cannot be switched off, and your own. A rule flags a page; it never stops a release.</p>
      {rules.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(rules.error)} />}
      {!data && !rules.isError && <SkeletonRegion label="Loading the rules"><SkeletonCard lines={3} /><SkeletonCard lines={3} /></SkeletonRegion>}
      {data && (
        <>
          <section aria-label="Your rules" className={styles.group} data-testid="timbre-custom-rules">
            <div className={styles.filterBar}>
              <h3 className={styles.groupTitle}>Your rules</h3>
              {isOwner && <Button kind="primary" size="md" data-testid="rule-add" onClick={() => setForm({})}>Add a rule</Button>}
            </div>
            {data.custom.length === 0 ? (
              <p className={styles.empty} data-testid="rules-none">{isOwner ? 'You have no rules of your own yet. Add one from a template, and try a dry run to see how many prototypes it would flag.' : 'There are no rules of your own yet. An owner can add them.'}</p>
            ) : (
              <ul className={styles.rules}>
                {data.custom.map((r) => (
                  <li key={r.id} className={styles.item} data-testid={`custom-rule-${r.id}`}>
                    <div>
                      <div className={styles.itemHead}>
                        <h4 className={styles.itemName}>{r.name}</h4>
                        {sevTag(r.severity)}
                        {!r.enabled && <Tag type="gray" size="sm">Off</Tag>}
                      </div>
                      <p className={styles.itemText}>{summary(r, data.templates.find((t) => t.id === r.template)?.title ?? r.template)}</p>
                      <p className={styles.itemText}>For: {r.product ? `only ${r.product}` : 'all prototypes'}</p>
                    </div>
                    {isOwner && (
                      <div className={styles.control}>
                        <Toggle id={`rule-on-${r.id}`} size="sm" labelText={`${r.name} is on`} hideLabel labelA="Off" labelB="On" toggled={r.enabled} disabled={update.isPending} onToggle={(on: boolean) => update.mutate({ id: r.id, body: { name: r.name, template: r.template, params: r.params, severity: r.severity, product: r.product, enabled: on } })} />
                        <div className={styles.controlActions}>
                          <Button kind="tertiary" size="sm" data-testid={`rule-edit-${r.id}`} onClick={() => setForm({ rule: r })}>Change</Button>
                          <Button kind="danger--ghost" size="sm" data-testid={`rule-remove-${r.id}`} onClick={() => setRemoving(r)}>Remove</Button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(update.isError || endException.isError) && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(update.error ?? endException.error)} />}
          </section>

          <section aria-label="Exceptions" className={styles.group} data-testid="timbre-exceptions">
            <h3 className={styles.groupTitle}>Exceptions</h3>
            <p className={styles.itemText}>An exception sets one rule aside for one prototype until a date, with a reason. It stays listed on the prototype and ends by itself. An owner adds one from a prototype's checks.</p>
            {data.exceptions.length === 0 ? (
              <p className={styles.empty} data-testid="exceptions-none">No exceptions.</p>
            ) : (
              <ul className={styles.rules}>
                {data.exceptions.map((e) => (
                  <li key={e.id} className={styles.item} data-testid={`exception-${e.id}`}>
                    <div>
                      <div className={styles.itemHead}>
                        <h4 className={styles.itemName}>{titleOf(e.rule)}</h4>
                        <Tag type={e.active ? 'blue' : 'gray'} size="sm">{e.active ? `Until ${day(e.expiresAt)}` : `Ended ${day(e.expiresAt)}`}</Tag>
                      </div>
                      <p className={styles.itemText}>{e.prototypeTitle}: {e.reason}{e.createdByName ? ` (${e.createdByName})` : ''}</p>
                    </div>
                    {isOwner && (
                      <div className={styles.controlActions}>
                        <Button kind="danger--ghost" size="sm" disabled={endException.isPending} data-testid={`exception-end-${e.id}`} onClick={() => endException.mutate(e.id)}>{e.active ? 'End now' : 'Remove'}</Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Core rules" className={styles.group}>
            <h3 className={styles.groupTitle}>Core rules, version {data.pack}</h3>
            <p className={styles.itemText}>They help find problems that matter for accessibility and consistency. Passing them is evidence, never a claim that a page is compliant.</p>
            <ul className={styles.rules} data-testid="timbre-rules">
              {data.rules.map((r) => (
                <li key={r.id} className={styles.item} data-testid={`rule-${r.id}`}>
                  <div>
                    <div className={styles.itemHead}>
                      <h4 className={styles.itemName}>{r.title}</h4>
                      {sevTag(r.severity)}
                    </div>
                    <p className={styles.itemText}><strong>Why:</strong> {r.reason}</p>
                    <p className={styles.itemText}><strong>To fix:</strong> {r.fix}</p>
                  </div>
                  <p className={styles.itemText}>Applies to: {r.appliesTo}</p>
                </li>
              ))}
            </ul>
          </section>
          {form && <RuleForm key={form.rule?.id ?? 'new'} templates={data.templates} rule={form.rule} onClose={() => setForm(null)} />}
          {removing && (
            <Modal
              open
              size="sm"
              danger
              modalLabel="Rules"
              modalHeading="Remove this rule?"
              primaryButtonText={remove.isPending ? 'Removing…' : 'Remove'}
              secondaryButtonText="Keep it"
              primaryButtonDisabled={remove.isPending}
              onRequestSubmit={async () => {
                try {
                  await remove.mutateAsync(removing.id)
                  setRemoving(null)
                } catch {
                  /* shown below */
                }
              }}
              onRequestClose={() => setRemoving(null)}
              onSecondarySubmit={() => setRemoving(null)}
            >
              <p className={styles.statusText}>“{removing.name}” stops flagging pages and the exceptions made to it are removed. Checks already made are worked out again without it.</p>
              {remove.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not removed" subtitle={friendlyMessage(remove.error)} />}
            </Modal>
          )}
        </>
      )}
          </TabPanel>
          <TabPanel className={styles.rulePanel}>{params.get('tab') === 'code' && <CodeRulesPanel isOwner={isOwner} />}</TabPanel>
        </TabPanels>
      </Tabs>
    </div>
  )
}
