import { useState } from 'react'
import { Button, InlineNotification, Select, SelectItem, TextInput } from '@carbon/react'
import { friendlyMessage } from '../../api/client'
import { useAddPulseOpportunitySource, usePulseSources } from '../../api/hooks'
import { CardAccordion } from '../../components/CardAccordion'
import styles from './PulseSources.module.scss'

const SCOPES = [
  { key: 'both', label: 'Open, and lost in the last 90 days' },
  { key: 'open', label: 'Open opportunities only' },
  { key: 'lost', label: 'Lost in the last 90 days only' },
] as const

// Settings, Apps (under Conversational Intelligence): the notes on Salesforce opportunities as a source. The owner names the fields (their API names) and which opportunities; only those fields are read. The source then
// appears in "Where Pulse listens" with the rest, where it is checked, switched off or removed.
export function PulseOpportunities() {
  const sources = usePulseSources()
  const add = useAddPulseOpportunitySource()
  const [fields, setFields] = useState('NextStep, Description')
  const [amountField, setAmountField] = useState('Amount')
  const [scope, setScope] = useState<(typeof SCOPES)[number]['key']>('both')
  if (sources.data?.sources.some((s) => s.kind === 'salesforce_opportunity')) return null
  const list = fields.split(',').map((f) => f.trim()).filter(Boolean)
  return (
    <CardAccordion ariaLabel="Opportunity notes" testId="pulse-opportunities-card" title="Salesforce opportunity notes" summary="Notes on opportunities as a source">
      <p className={styles.text}>
        Read the notes on opportunities as customer signals, with the opportunity's amount, stage and close date, so topics can show how much is at stake. Name the fields to read by their API names. Only those fields are read, and nothing is
        written back. Name only fields that are fine to read: everything in them counts at once.
      </p>
      <div className={styles.add}>
        <TextInput id="opp-fields" data-testid="opp-fields" labelText="Fields to read (up to five)" helperText="For example NextStep, Description, Loss_Reason__c" value={fields} onChange={(e) => setFields(e.target.value)} />
        <TextInput id="opp-amount" data-testid="opp-amount" labelText="Amount field" value={amountField} onChange={(e) => setAmountField(e.target.value)} />
      </div>
      <div className={styles.row}>
        <Select id="opp-scope" data-testid="opp-scope" labelText="Which opportunities" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
          {SCOPES.map((s) => (
            <SelectItem key={s.key} value={s.key} text={s.label} />
          ))}
        </Select>
      </div>
      {add.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Not added" subtitle={friendlyMessage(add.error)} data-testid="opp-add-error" />}
      <div>
        <Button kind="primary" size="md" data-testid="opp-add" disabled={!list.length || list.length > 5 || !amountField.trim() || add.isPending} onClick={() => add.mutate({ fields: list, scope, amountField: amountField.trim() })}>
          {add.isPending ? 'Adding…' : 'Add opportunity notes'}
        </Button>
      </div>
    </CardAccordion>
  )
}
