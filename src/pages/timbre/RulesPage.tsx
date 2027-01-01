import { useState } from 'react'
import { StatusTag } from '../../components/StatusTag'
import { Button, InlineNotification, Modal, Tab, TabList, Tabs, Tag, Toggle } from '@carbon/react'
import { friendlyMessage, type RuleSetRow, type TimbreCustomRule } from '../../api/client'
import { useDeleteTimbreRule, useMe, useSetTimbreRuleFlag, useTimbreRules, useUpdateTimbreRule } from '../../api/hooks'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import { DesignSystemHeader } from './DesignSystemHeader'
import { RuleForm } from './RuleForm'
import { TimbreNotFound } from './TimbreNotFound'
import styles from './Timbre.module.scss'
import { EmptyNote } from '../../components/EmptyState'

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
const flagTag = (flag: string) => <StatusTag kind={flag === 'block' ? 'error' : 'warning'} size="sm">{flag === 'block' ? 'Block' : 'Warn'}</StatusTag>
const sevTag = (s: string) => flagTag(s === 'error' ? 'block' : 'warn')
const WHERE = { page: 'Rendered pages', code: 'Code in your repo', both: 'Pages and code' } as const
const summary = (r: TimbreCustomRule, title: string) => `${title}${Object.values(r.params).length ? ': ' + Object.values(r.params).map((v) => (Array.isArray(v) ? v.join(', ') : String(v))).join('; ') : ''}`

// One rule set (2026-12-18): every rule has one flag, Warn or Block, whether it runs on a rendered page or on code. Harmonic sets the flag; a team may only tighten it, with no approval.
export function RulesPage() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const rules = useTimbreRules(!!access)
  const update = useUpdateTimbreRule()
  const remove = useDeleteTimbreRule()
  const setFlag = useSetTimbreRuleFlag()
  const [cat, setCat] = useState(0)
  const [form, setForm] = useState<{ rule?: TimbreCustomRule } | null>(null)
  const [removing, setRemoving] = useState<TimbreCustomRule | null>(null)
  if (!me.data) return null
  if (!access) return <TimbreNotFound />
  const isOwner = access === 'owner'
  const data = rules.data
  const groups = data?.groups ?? []
  const shown: RuleSetRow[] = (data?.ruleSet ?? []).filter((r) => cat === 0 || r.group === groups[cat - 1]?.id)
  const count = (g: string) => (data?.ruleSet ?? []).filter((r) => r.group === g).length
  return (
    <div className={styles.page}>
      <DesignSystemHeader />
      <p className={styles.intro}>One set of rules for pages and code. Each has one flag: Warn shows the problem, Block refuses it. Harmonic sets each flag and leans toward Block, accessibility always. You can make a rule stricter; you cannot loosen one.</p>
      {data && (
        <Tabs selectedIndex={cat} onChange={({ selectedIndex }) => setCat(selectedIndex)}>
          <TabList aria-label="Kinds of rules" className={styles.ruleTabs}>
            <Tab data-testid="rules-cat-all">{`All rules (${data.ruleSet.length})`}</Tab>
            {groups.map((g) => <Tab key={g.id} data-testid={`rules-cat-${g.id}`}>{`${g.title} (${count(g.id)})`}</Tab>)}
            <Tab data-testid="rules-cat-yours">{`Your rules (${data.custom.length})`}</Tab>
          </TabList>
        </Tabs>
      )}
      {rules.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(rules.error)} />}
      {!data && !rules.isError && <SkeletonRegion label="Loading the rules"><SkeletonCard lines={3} /><SkeletonCard lines={3} /></SkeletonRegion>}
      {data && (
        <>
          {cat !== groups.length + 1 && (
          <section aria-label="Rules" className={styles.group}>
            <p className={styles.itemText}>Rule set version {data.pack}. Passing is evidence, never a claim that a page is compliant.</p>
            <ul className={styles.rules} data-testid="timbre-rules">
              {shown.map((r) => (
                <li key={r.id} className={styles.item} data-testid={`rule-${r.id}`} data-flag={r.flag}>
                  <div>
                    <div className={styles.itemHead}>
                      <h4 className={styles.itemName}>{r.title}</h4>
                      {flagTag(r.flag)}
                    </div>
                    <p className={styles.itemText}>Harmonic's flag: {r.defaultFlag === 'block' ? 'Block' : 'Warn'}{r.flag !== r.defaultFlag ? '. Your team has made it Block.' : ''} Checked on: {WHERE[r.appliesTo as keyof typeof WHERE]}.</p>
                    <p className={styles.itemText}><strong>Why:</strong> {r.reason}</p>
                    <p className={styles.itemText}><strong>To fix:</strong> {r.fix}</p>
                  </div>
                  {isOwner && r.defaultFlag === 'warn' && (
                    <div className={styles.control}>
                      <Button kind="tertiary" size="sm" data-testid={`rule-flag-${r.id}`} disabled={setFlag.isPending} onClick={() => setFlag.mutate({ rule: r.id, flag: r.flag === 'block' ? 'warn' : 'block' })}>{r.flag === 'block' ? "Back to Harmonic's default" : 'Make this rule block'}</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {setFlag.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(setFlag.error)} />}
          </section>
          )}
          {cat === groups.length + 1 && (
          <section aria-label="Your rules" className={styles.group} data-testid="timbre-custom-rules">
            <div className={styles.filterBar}>
              <h3 className={styles.groupTitle}>Your rules</h3>
              {isOwner && <Button kind="primary" size="md" data-testid="rule-add" onClick={() => setForm({})}>Add a rule</Button>}
            </div>
            {data.custom.length === 0 ? (
              <EmptyNote testId="rules-none">{isOwner ? 'You have no rules of your own yet. Add one from a template, and try a dry run to see how many prototypes it would flag.' : 'There are no rules of your own yet. An owner can add them.'}</EmptyNote>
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
            {update.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(update.error)} />}
          </section>

          )}
          {form && <RuleForm key={form.rule?.id ?? 'new'} templates={data.templates} rule={form.rule} onClose={() => setForm(null)} />}
          {removing && (
            <Modal
              open
              size="sm"
              danger alert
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
              <p className={styles.statusText}>“{removing.name}” stops flagging pages. Checks already made are worked out again without it.</p>
              {remove.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not removed" subtitle={friendlyMessage(remove.error)} />}
            </Modal>
          )}
        </>
      )}
    </div>
  )
}
