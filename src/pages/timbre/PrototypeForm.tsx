import { useState } from 'react'
import { InlineNotification, Modal, Select, SelectItem, TextArea, TextInput } from '@carbon/react'
import { friendlyMessage, type TimbrePrototype } from '../../api/client'
import { useCheckTimbrePrototype, useCreateTimbrePrototype, useUpdateTimbrePrototype } from '../../api/hooks'
import { STATUS_LABEL } from './statusLabels'
import styles from './Timbre.module.scss'

// Adding or changing a gallery entry: a prototype is registered by its link, with the pattern it shows and how it is used.
export function PrototypeForm({ open, prototype, onClose, onSaved }: { open: boolean; prototype?: TimbrePrototype; onClose: () => void; onSaved?: (p: TimbrePrototype) => void }) {
  const create = useCreateTimbrePrototype()
  const update = useUpdateTimbrePrototype()
  const check = useCheckTimbrePrototype()
  const [title, setTitle] = useState(prototype?.title ?? '')
  const [url, setUrl] = useState(prototype?.url ?? '')
  const [product, setProduct] = useState(prototype?.product ?? '')
  const [pattern, setPattern] = useState(prototype?.pattern ?? '')
  const [status, setStatus] = useState(prototype?.status ?? 'exploring')
  const [notes, setNotes] = useState(prototype?.usageNotes ?? '')
  const [tags, setTags] = useState((prototype?.tags ?? []).join(', '))
  const [why, setWhy] = useState(prototype?.why ?? '')
  const [principles, setPrinciples] = useState((prototype?.principles ?? []).join('\n'))
  const lines = (v: string) => v.split('\n').map((l) => l.trim()).filter(Boolean)
  const pending = create.isPending || update.isPending
  const error = create.error ?? update.error
  const submit = async () => {
    // An entry made by a gallery approval points at a Current work version and has no address of its own to send.
    const address = prototype?.work ? {} : { url: url.trim() }
    const body = { title: title.trim(), ...address, product: product.trim() || null, pattern: pattern.trim() || null, usageNotes: notes.trim() || null, status: status as TimbrePrototype['status'], tags: tags.split(',').map((t) => t.trim()).filter(Boolean), why: why.trim() || null, principles: lines(principles) }
    try {
      const saved = prototype ? await update.mutateAsync({ id: prototype.id, body }) : await create.mutateAsync(body)
      // A new link gets its rendered check, and so its picture and score, without being asked. It runs behind the page; a failure shows with the checks.
      if (!prototype || prototype.url !== saved.url) check.mutate(saved.id)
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
      modalLabel="Prototypes"
      modalHeading={prototype ? 'Change prototype' : 'Add a prototype'}
      primaryButtonText={pending ? 'Saving…' : 'Save'}
      secondaryButtonText="Cancel"
      primaryButtonDisabled={pending || !title.trim() || (!prototype?.work && !url.trim())}
      onRequestSubmit={submit}
      onRequestClose={onClose}
      onSecondarySubmit={onClose}
    >
      <div className={styles.form}>
        <TextInput id="proto-title" data-testid="proto-title" labelText="Title" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
        {!prototype?.work && <TextInput id="proto-url" data-testid="proto-url" labelText="Link to the prototype" helperText="It opens in a new tab. It must start with http:// or https://." value={url} onChange={(e) => setUrl(e.target.value)} />}
        <TextInput id="proto-product" labelText="Product (optional)" value={product} maxLength={80} onChange={(e) => setProduct(e.target.value)} />
        <TextInput id="proto-pattern" labelText="Pattern it shows (optional)" helperText="For example Data table, Wizard or Empty state." value={pattern} maxLength={120} onChange={(e) => setPattern(e.target.value)} />
        <Select id="proto-status" labelText="Status" value={status} onChange={(e) => setStatus(e.target.value as TimbrePrototype['status'])}>
          {Object.entries(STATUS_LABEL).map(([k, label]) => <SelectItem key={k} value={k} text={label} />)}
        </Select>
        <TextArea id="proto-notes" labelText="Summary (optional)" helperText="One or two sentences under the title: what it is and how it is used." rows={3} value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} />
        <TextArea id="proto-why" data-testid="proto-why" labelText="Why it's useful (optional)" rows={3} value={why} maxLength={1000} onChange={(e) => setWhy(e.target.value)} />
        <TextArea id="proto-principles" data-testid="proto-principles" labelText="Where it's used (optional)" helperText="One per line, up to eight." rows={4} value={principles} onChange={(e) => setPrinciples(e.target.value)} />
        <TextInput id="proto-tags" labelText="Tags (optional)" helperText="Separate with commas." value={tags} onChange={(e) => setTags(e.target.value)} />
        {error && <InlineNotification hideCloseButton lowContrast kind="error" title="Not saved" subtitle={friendlyMessage(error)} />}
      </div>
    </Modal>
  )
}
