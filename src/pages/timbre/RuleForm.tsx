import { useMemo, useState } from 'react'
import { Button, InlineNotification, Modal, Select, SelectItem, TextArea, TextInput } from '@carbon/react'
import { friendlyMessage, type TimbreCustomRule, type TimbreTemplate } from '../../api/client'
import { useCreateTimbreRule, useDryRunTimbreRule, useTimbrePrototypes, useUpdateTimbreRule } from '../../api/hooks'
import styles from './Timbre.module.scss'

type Values = Record<string, string>
const asText = (v: unknown): string => (Array.isArray(v) ? v.join('\n') : v === undefined || v === null ? '' : String(v))
const initial = (t: TimbreTemplate | undefined, given?: Record<string, unknown>): Values => Object.fromEntries((t?.params ?? []).map((p) => [p.key, asText(given?.[p.key] ?? p.default)]))

// An owner's rule, built from a template: say what to measure, give it a limit and a severity, and choose which prototypes it is for. "Dry run" shows what it would flag before anything is saved.
export function RuleForm({ templates, rule, onClose }: { templates: TimbreTemplate[]; rule?: TimbreCustomRule; onClose: () => void }) {
  const create = useCreateTimbreRule()
  const update = useUpdateTimbreRule()
  const dry = useDryRunTimbreRule()
  const gallery = useTimbrePrototypes({})
  const [name, setName] = useState(rule?.name ?? '')
  const [templateId, setTemplateId] = useState(rule?.template ?? templates[0]?.id ?? '')
  const template = templates.find((t) => t.id === templateId)
  const [values, setValues] = useState<Values>(initial(templates.find((t) => t.id === (rule?.template ?? templates[0]?.id)), rule?.params))
  const [severity, setSeverity] = useState<'error' | 'warning'>(rule?.severity ?? 'warning')
  const [product, setProduct] = useState(rule?.product ?? '')
  const pending = create.isPending || update.isPending
  const products = gallery.data?.facets.products ?? []
  const body = useMemo(() => {
    const params: Record<string, number | string[]> = {}
    for (const p of template?.params ?? []) params[p.key] = p.type === 'number' ? Number(values[p.key]) : (values[p.key] ?? '').split(/[\n,]/).map((x) => x.trim()).filter(Boolean)
    return { name: name.trim() || template?.title || 'Rule', template: templateId, params, severity, product: product || null }
  }, [name, template, templateId, values, severity, product])
  const pick = (id: string) => {
    setTemplateId(id)
    setValues(initial(templates.find((t) => t.id === id)))
    dry.reset()
  }
  const submit = async () => {
    try {
      if (rule) await update.mutateAsync({ id: rule.id, body: { ...body, enabled: rule.enabled } })
      else await create.mutateAsync(body)
      onClose()
    } catch {
      /* shown below */
    }
  }
  const result = dry.data
  return (
    <Modal
      open
      size="md"
      modalLabel="Rules"
      modalHeading={rule ? 'Change your rule' : 'Add a rule'}
      primaryButtonText={pending ? 'Saving…' : 'Save rule'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={pending || !name.trim()}
      onRequestSubmit={submit}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
    >
      <div className={styles.form}>
        <TextInput id="rule-name" data-testid="rule-name" labelText="Name" helperText="What people see when a page fails it." value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        <Select id="rule-template" data-testid="rule-template" labelText="What to measure" helperText={template?.description} value={templateId} onChange={(e) => pick(e.target.value)}>
          {templates.map((t) => <SelectItem key={t.id} value={t.id} text={t.title} />)}
        </Select>
        {template?.params.map((p) =>
          p.type === 'list' ? (
            <TextArea key={p.key} id={`rule-param-${p.key}`} data-testid={`rule-param-${p.key}`} labelText={p.label} helperText={p.help} rows={3} value={values[p.key] ?? ''} onChange={(e) => { setValues({ ...values, [p.key]: e.target.value }); dry.reset() }} />
          ) : (
            <TextInput key={p.key} id={`rule-param-${p.key}`} data-testid={`rule-param-${p.key}`} labelText={p.label} helperText={p.help} inputMode="decimal" value={values[p.key] ?? ''} onChange={(e) => { setValues({ ...values, [p.key]: e.target.value }); dry.reset() }} />
          ),
        )}
        <Select id="rule-severity" labelText="When a page fails it" helperText="An error costs more than a warning. Neither stops a release." value={severity} onChange={(e) => { setSeverity(e.target.value as 'error' | 'warning'); dry.reset() }}>
          <SelectItem value="warning" text="Warning" />
          <SelectItem value="error" text="Error" />
        </Select>
        <Select id="rule-product" data-testid="rule-product" labelText="Which prototypes" value={product} onChange={(e) => { setProduct(e.target.value); dry.reset() }}>
          <SelectItem value="" text="All prototypes" />
          {products.map((p) => <SelectItem key={p} value={p} text={`Only ${p}`} />)}
        </Select>
        <div>
          <Button kind="tertiary" size="md" data-testid="rule-dry-run" disabled={dry.isPending} onClick={() => dry.mutate(body)}>{dry.isPending ? 'Counting…' : 'Dry run'}</Button>
        </div>
        {dry.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Cannot count yet" subtitle={friendlyMessage(dry.error)} />}
        {result && (
          <div className={styles.dry} data-testid="rule-dry-result">
            <p className={styles.statusText}><strong>This would flag {result.flagged} of {result.checked} checked {result.checked === 1 ? 'prototype' : 'prototypes'}.</strong>{result.notChecked.length ? ` ${result.notChecked.length} in scope ${result.notChecked.length === 1 ? 'has' : 'have'} not been checked yet, so cannot be counted.` : ''}</p>
            {result.prototypes.length > 0 && (
              <ul className={styles.examples}>
                {result.prototypes.map((p) => <li key={p.id}>{p.title}: {p.examples[0]}{p.count > 1 ? ` and ${p.count - 1} more` : ''}</li>)}
              </ul>
            )}
          </div>
        )}
        {(create.error ?? update.error) && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(create.error ?? update.error)} />}
      </div>
    </Modal>
  )
}
