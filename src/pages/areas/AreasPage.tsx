import { Button, Dropdown, InlineNotification, Modal, OverflowMenu, OverflowMenuItem, Tab, TabList, TabPanel, TabPanels, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tabs, Tag, TextInput } from '@carbon/react'
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApiRequestError, friendlyMessage, type Area } from '../../api/client'
import { useAcceptAreaProposal, useAreaProposals, useAreas, useCreateArea, useDismissAreaProposal, useMe, useMergeArea, useRetireArea, useUpdateArea } from '../../api/hooks'
import table from '../../components/DataTable.module.scss'
import styles from './AreasPage.module.scss'
import { EmptyNote } from '../../components/EmptyState'
import { LoadingSkeleton } from '../../components/Skeletons'

// The distinct theme titles behind a suggestion (the same theme is often raised in several projects).
const titles = (p: { themes: { title: string }[] }) => [...new Set(p.themes.map((t) => t.title))]

type Action = { kind: 'edit' | 'merge' | 'retire'; area: Area } | null

const used = (a: Area) => {
  const parts = [
    a.usage.tasks && `${a.usage.tasks} ${a.usage.tasks === 1 ? 'question or task' : 'questions and tasks'}`,
    a.usage.themes && `${a.usage.themes} ${a.usage.themes === 1 ? 'theme' : 'themes'}`,
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'Not used yet'
}

// The two views of the categories: tabs of their own inside the workspace setup, and plain panels in Settings (where the Settings menu chooses, by ?tab=).
function Frame({ embedded, tab, onTab, canAdd, matchesCount, children }: { embedded: boolean; tab: number; onTab: (i: number) => void; canAdd: boolean; matchesCount: number; children: ReactNode }) {
  if (!embedded) return <>{children}</>
  return (
    <Tabs selectedIndex={tab} onChange={({ selectedIndex }) => onTab(selectedIndex)}>
      <TabList aria-label="Experience categories views">
        <Tab data-testid="tab-current">Current Categories</Tab>
        {canAdd && <Tab data-testid="tab-matches">Relevant Word Matches{matchesCount > 0 ? ` · ${matchesCount}` : ''}</Tab>}
      </TabList>
      <TabPanels>{children}</TabPanels>
    </Tabs>
  )
}
function Panel({ embedded, children }: { embedded: boolean; children: ReactNode }) {
  return embedded ? <TabPanel className={styles.tabPanel}>{children}</TabPanel> : <div className={styles.tabPanel}>{children}</div>
}

// The shared list of experience categories. Everyone who can open Settings reads it, an editor adds one (the duplicate check is in the dialog) and
// edits one, and only an owner merges and retires (those change a lot of existing work at once). Connected: it owns the dialogs' state.
export function AreasPage({ embedded = false }: { /** Inside the workspace setup: no Settings header, the setup has its own. */ embedded?: boolean } = {}) {
  const areas = useAreas()
  const me = useMe()
  const update = useUpdateArea()
  const merge = useMergeArea()
  const retire = useRetireArea()
  const create = useCreateArea()
  const proposals = useAreaProposals()
  const accept = useAcceptAreaProposal()
  const dismiss = useDismissAreaProposal()
  // In Settings the open view is in the address (?tab=matches), chosen from the Settings menu; inside the workspace setup (embedded) it is a pair of tabs of its own.
  const [params] = useSearchParams()
  const [localTab, setTab] = useState(0)
  const [newName, setNewName] = useState('')
  const [heard, setHeard] = useState<{ existing?: string; similar: string[]; error?: string }>({ similar: [] })
  const [action, setAction] = useState<Action>(null)
  const [name, setName] = useState('')
  const [definition, setDefinition] = useState('')
  const [aliases, setAliases] = useState('')
  const [target, setTarget] = useState<Area | null>(null)
  const [error, setError] = useState<string | null>(null)

  const isOwner = me.data?.role === 'owner'
  const canAdd = isOwner || me.data?.role === 'editor'
  const all = areas.data?.data ?? []
  const live = all.filter((a) => !a.retired)
  const retired = all.filter((a) => a.retired)

  const open = (kind: 'edit' | 'merge' | 'retire', area: Area) => {
    setError(null)
    setTarget(null)
    setName(area.name)
    setDefinition(area.definition ?? '')
    setAliases(area.aliases.join(', '))
    setAction({ kind, area })
  }
  const close = () => setAction(null)
  const run = async () => {
    if (!action) return
    setError(null)
    try {
      if (action.kind === 'edit') await update.mutateAsync({ id: action.area.id, version: action.area.version, body: { name, definition: definition.trim() || null, aliases: aliases.split(',').map((a) => a.trim()).filter(Boolean) } })
      else if (action.kind === 'merge' && target) await merge.mutateAsync({ id: action.area.id, intoId: target.id })
      else if (action.kind === 'retire') await retire.mutateAsync(action.area.id)
      close()
    } catch (err) {
      setError(err instanceof ApiRequestError && err.code === 'duplicate_area' ? `“${err.extra.existing?.name}” is the same category. Merge them instead.` : friendlyMessage(err))
    }
  }
  // Adding by typing, as on a question. The same name (or another name of one) is not added twice; a look-alike is shown and may still be added.
  const add = async (force: boolean) => {
    setHeard({ similar: [] })
    try {
      await create.mutateAsync({ name: newName, definition: null, aliases: [], force })
      setNewName('')
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'duplicate_area') setHeard({ existing: err.extra.existing?.name, similar: [] })
      else if (err instanceof ApiRequestError && err.code === 'similar_area') setHeard({ similar: (err.extra.similar ?? []).map((x: { name: string }) => x.name) })
      else setHeard({ similar: [], error: friendlyMessage(err) })
    }
  }
  const tab = embedded ? localTab : params.get('tab') === 'matches' && canAdd ? 1 : 0
  const busy = update.isPending || merge.isPending || retire.isPending

  return (
    <div className={styles.page}>
      <p className={styles.intro}>What research is about, in one shared set of words. A question to ask or a task to observe names its category, so what people say is described the same way across studies and duplicates are caught early. A category is a label, never a requirement.</p>
      <Frame embedded={embedded} tab={tab} onTab={setTab} canAdd={canAdd} matchesCount={proposals.data?.length ?? 0}>
          <Panel embedded={embedded}>
        {tab === 0 && (
        <div className={styles.list}>
      {canAdd && (
        <div className={styles.add}>
          <div className={styles.addRow}>
            <TextInput
              id="add-area-name"
              labelText="Add a category"
              placeholder="Type a name, for example Scheduling"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value)
                setHeard({ similar: [] })
              }}
              onKeyDown={(e) => e.key === 'Enter' && newName.trim().length >= 2 && !create.isPending && void add(false)}
            />
            <Button kind="primary" size="md" disabled={newName.trim().length < 2 || create.isPending} onClick={() => void add(false)}>
              Add
            </Button>
          </div>
          {/* Under the row, not inside the field: a helper line inside it makes the field taller, and the button, aligned to the field's bottom, then sat below the input box. */}
          <p className={styles.addHelp}>It joins the list for everyone. Questions can also add one as you type.</p>
          {heard.existing && <InlineNotification kind="warning" lowContrast hideCloseButton title="Already on the list" subtitle={`“${heard.existing}” is the same category.`} />}
          {heard.similar.length > 0 && (
            <div className={styles.found} data-testid="area-similar">
              <InlineNotification kind="info" lowContrast hideCloseButton title="This looks like a category you have" subtitle={`${heard.similar.map((n) => `“${n}”`).join(' and ')} may already cover it.`} />
              <Button kind="tertiary" size="sm" onClick={() => void add(true)}>
                Add it anyway
              </Button>
            </div>
          )}
          {heard.error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not added" subtitle={heard.error} />}
        </div>
      )}
      {areas.isPending && <LoadingSkeleton label="Loading the experience categories" shape="list" rows={4} />}
      {areas.isError && <InlineNotification kind="error" lowContrast hideCloseButton title="Could not load the categories" subtitle={friendlyMessage(areas.error)} />}
      {areas.isSuccess && live.length === 0 && <EmptyNote>No experience categories yet. Add the first one, or type one in the Experience category box on a question in the Test Plan.</EmptyNote>}
      {live.length > 0 && (
        <TableContainer className={table.table}>
          <Table size="lg" aria-label="Experience categories">
            <TableHead>
              <TableRow>
                {['Category', 'Other names', 'Used by'].map((h) => (
                  <TableHeader key={h}>{h}</TableHeader>
                ))}
                <TableHeader className={table.end}>
                  <span className={styles.srOnly}>Actions</span>
                </TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {live.map((a) => (
                <TableRow key={a.id} data-testid={`area-${a.name}`}>
                  <TableCell>
                    <p className={styles.name}>{a.name}</p>
                    {a.definition && <p className={styles.definition}>{a.definition}</p>}
                  </TableCell>
                  <TableCell>
                    <div className={styles.tags}>
                      {a.aliases.map((x) => (
                        <Tag key={x} size="sm" type="gray">
                          {x}
                        </Tag>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>{used(a)}</TableCell>
                  <TableCell className={table.end}>
                    <div className={styles.actions}>
                      {canAdd && (
                        <OverflowMenu iconDescription={`Actions for ${a.name}`} flipped size="sm">
                          <OverflowMenuItem itemText="Edit" onClick={() => open('edit', a)} />
                          {isOwner && <OverflowMenuItem itemText="Merge into another category" disabled={live.length < 2} onClick={() => open('merge', a)} />}
                          {isOwner && <OverflowMenuItem itemText="Retire" isDelete onClick={() => open('retire', a)} />}
                        </OverflowMenu>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {retired.length > 0 && (
        <section aria-label="Retired categories" className={styles.retired}>
          <h2 className={styles.retiredHead}>Retired</h2>
          <p className={styles.definition}>
            {retired.map((a) => (a.mergedInto ? `${a.name} (merged into ${all.find((x) => x.id === a.mergedInto)?.name ?? 'another area'})` : a.name)).join(' · ')}
          </p>
        </section>
      )}

        </div>
        )}
          </Panel>
          {canAdd && (
          <Panel embedded={embedded}>
        {tab === 1 && (
        <section className={styles.proposals} aria-label="Relevant word matches" data-testid="area-proposals">
          <h2 className={styles.retiredHead}>Relevant word matches</h2>
          {(proposals.data?.length ?? 0) === 0 && <EmptyNote>No matches right now. When themes with no category keep coming back around a word that no category covers, it is offered here.</EmptyNote>}
          <p className={styles.definition}>Themes with no category keep coming back around these words. Add one and its themes are filed under it for everyone.</p>
          {(proposals.data ?? []).map((p) => (
            <div key={p.key} className={styles.proposal} data-testid={`area-proposal-${p.name}`}>
              <div>
                <p className={styles.name}>{p.name}</p>
                <p className={styles.definition}>
                  {p.themes.length} themes · {p.participants} participants · {p.projects} {p.projects === 1 ? 'project' : 'projects'}
                </p>
                <p className={styles.definition}>{titles(p).slice(0, 4).join(' · ')}{titles(p).length > 4 ? ` · and ${titles(p).length - 4} more` : ''}</p>
              </div>
              <div className={styles.proposalActions}>
                <Button kind="primary" size="sm" disabled={accept.isPending || dismiss.isPending} onClick={() => accept.mutate({ key: p.key })}>
                  Add category
                </Button>
                <Button kind="ghost" size="sm" disabled={accept.isPending || dismiss.isPending} onClick={() => dismiss.mutate(p.key)}>
                  Not now
                </Button>
              </div>
            </div>
          ))}
          {accept.isError && <InlineNotification kind="error" lowContrast hideCloseButton title="Not added" subtitle={friendlyMessage(accept.error)} />}
        </section>
        )}
          </Panel>
          )}
      </Frame>

      <Modal
        open={action?.kind === 'edit'}
        size="sm"
        modalHeading={`Edit ${action?.area.name ?? 'category'}`}
        primaryButtonText={busy ? 'Saving…' : 'Save'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={name.trim().length < 2 || busy}
        onRequestClose={close}
        onRequestSubmit={() => void run()}
      >
        <div className={styles.form}>
          <TextInput id="edit-area-name" labelText="Name" value={name} onChange={(e) => setName(e.target.value)} helperText="A new name keeps the old one as another name, so it is still recognised." />
          <TextInput id="edit-area-definition" labelText="What is in this category" value={definition} onChange={(e) => setDefinition(e.target.value)} />
          <TextInput id="edit-area-aliases" labelText="Other names people use" helperText="Separate with commas" value={aliases} onChange={(e) => setAliases(e.target.value)} />
          {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not saved" subtitle={error} />}
        </div>
      </Modal>

      <Modal
        open={action?.kind === 'merge'}
        size="sm"
        modalHeading={`Merge ${action?.area.name ?? 'category'} into another category`}
        primaryButtonText={busy ? 'Merging…' : 'Merge'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={!target || busy}
        onRequestClose={close}
        onRequestSubmit={() => void run()}
      >
        <div className={styles.form}>
          <p className={styles.confirm}>Everything that uses {action?.area.name} moves to the category you choose, and {action?.area.name} becomes another name for it.</p>
          <Dropdown
            id="merge-area-target"
            titleText="Merge into"
            label="Choose a category"
            items={live.filter((a) => a.id !== action?.area.id)}
            itemToString={(a: Area | null) => a?.name ?? ''}
            selectedItem={target}
            onChange={({ selectedItem }: { selectedItem?: Area | null }) => setTarget(selectedItem ?? null)}
          />
          {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not merged" subtitle={error} />}
        </div>
      </Modal>

      <Modal
        open={action?.kind === 'retire'}
        danger alert
        size="sm"
        modalHeading={`Retire ${action?.area.name ?? 'category'}?`}
        primaryButtonText={busy ? 'Retiring…' : 'Retire'}
        secondaryButtonText="Cancel"
        primaryButtonDisabled={busy}
        onRequestClose={close}
        onRequestSubmit={() => void run()}
      >
        <p className={styles.confirm}>It leaves the list people choose from. Questions, tasks and test items that already use it keep it. To combine it with another category instead, use Merge.</p>
        {error && <InlineNotification kind="error" lowContrast hideCloseButton title="Not retired" subtitle={error} />}
      </Modal>
    </div>
  )
}
