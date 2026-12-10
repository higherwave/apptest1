import { useState } from 'react'
import { InlineNotification, Modal, Select, SelectItem, TextArea, TextInput } from '@carbon/react'
import { friendlyMessage, type TimbrePrototype } from '../../api/client'
import { useCreateTimbrePrototype, useUpdateTimbrePrototype } from '../../api/hooks'
import { STATUS_LABEL } from './statusLabels'
import styles from './Timbre.module.scss'

// Adding or changing a gallery entry: a prototype is registered by its link, with the pattern it shows and how it is used.
export function PrototypeForm({ open, prototype, onClose, onSaved }: { open: boolean; prototype?: TimbrePrototype; onClose: () => void; onSaved?: (p: TimbrePrototype) => void }) {
  const create = useCreateTimbrePrototype()
  const update = useUpdateTimbrePrototype()
  const [title, setTitle] = useState(prototype?.title ?? '')
  const [url, setUrl] = useState(prototype?.url ?? '')
  const [product, setProduct] = useState(prototype?.product ?? '')
  const [pattern, setPattern] = useState(prototype?.pattern ?? '')
  const [status, setStatus] = useState(prototype?.status ?? 'exploring')
  const [notes, setNotes] = useState(prototype?.usageNotes ?? '')
  const [tags, setTags] = useState((prototype?.tags ?? []).join(', '))
  const [why, setWhy] = useState(prototype?.why ?? '')
  const [principles, setPrinciples] = useState((prototype?.principles ?? []).join('\n'))
  const [extend, setExtend] = useState((prototype?.waysToExtend ?? []).join('\n'))
  const lines = (v: string) => v.split('\n').map((l) => l.trim()).filter(Boolean)
  const pending = create.isPending || update.isPending
  const error = create.error ?? update.error
  const submit = async () => {
    const body = { title: title.trim(), url: url.trim(), product: product.trim() || null, pattern: pattern.trim() || null, usageNotes: notes.trim() || null, status: status as TimbrePrototype['status'], tags: tags.split(',').map((t) => t.trim()).filter(Boolean), why: why.trim() || null, principles: lines(principles), waysToExtend: lines(extend) }
    try {
      const saved = prototype ? await update.mutateAsync({ id: prototype.id, body }) : await create.mutateAsync(body)
      onSaved?.(saved)
      onClose()
    } catch {
      /* shown below */
    }
  }
  return (
    <Modal
      open={open}
      size="md"
      modalLabel="Prototype gallery"
      modalHeading={prototype ? 'Change prototype' : 'Add a prototype'}
      primaryButtonText={pending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={pending || !title.trim() || !url.trim()}
      onRequestSubmit={submit}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
    >
      <div className={styles.form}>
        <TextInput id="proto-title" data-testid="proto-title" labelText="Title" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
        <TextInput id="proto-url" data-testid="proto-url" labelText="Link to the prototype" helperText="It opens in a new tab. It must start with http:// or https://." value={url} onChange={(e) => setUrl(e.target.value)} />
        <TextInput id="proto-product" labelText="Product (optional)" value={product} maxLength={80} onChange={(e) => setProduct(e.target.value)} />
        <TextInput id="proto-pattern" labelText="Pattern it shows (optional)" helperText="For example Data table, Wizard or Empty state." value={pattern} maxLength={120} onChange={(e) => setPattern(e.target.value)} />
        <Select id="proto-status" labelText="Status" value={status} onChange={(e) => setStatus(e.target.value as TimbrePrototype['status'])}>
          {Object.entries(STATUS_LABEL).map(([k, label]) => <SelectItem key={k} value={k} text={label} />)}
        </Select>
        <TextArea id="proto-notes" labelText="Summary (optional)" helperText="One or two sentences under the title: what it is and how it is used." rows={3} value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} />
        <TextArea id="proto-why" data-testid="proto-why" labelText="Why it's useful (optional)" rows={3} value={why} maxLength={1000} onChange={(e) => setWhy(e.target.value)} />
        <TextArea id="proto-principles" data-testid="proto-principles" labelText="Design principles (optional)" helperText="One per line, up to eight." rows={4} value={principles} onChange={(e) => setPrinciples(e.target.value)} />
        <TextArea id="proto-extend" data-testid="proto-extend" labelText="Ways to extend (optional)" helperText="One per line, up to eight." rows={3} value={extend} onChange={(e) => setExtend(e.target.value)} />
        <TextInput id="proto-tags" labelText="Tags (optional)" helperText="Separate with commas." value={tags} onChange={(e) => setTags(e.target.value)} />
        {error && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(error)} />}
      </div>
    </Modal>
  )
}
