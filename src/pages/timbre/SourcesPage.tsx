import { useState } from 'react'
import { Button, InlineNotification, Table, TableBody, TableCell, TableContainer, TableHead, TableHeader, TableRow, Tag, TextInput, Tile } from '@carbon/react'
import { Link, useNavigate } from 'react-router-dom'
import { friendlyMessage, type TimbreSource } from '../../api/client'
import { useAddTimbreStorybook, useMe, useRemoveTimbreSource, useTimbreSources } from '../../api/hooks'
import { SkeletonList, SkeletonRegion } from '../../components/Skeletons'
import { SYSTEM_NAME, when } from './importText'
import table from '../../components/DataTable.module.scss'
import styles from './Import.module.scss'
import { EmptyNote } from '../../components/EmptyState'

// Connect sources (Harmonic step 2b): what a team's design system is read from, and how each source was last found. Token files, packages and element folders
// are known from the imports that read them (`design-rules import` reads them on the team's machine; only its results are uploaded). A Storybook link is saved
// for people to find and never opened by Harmonic. A GitHub repo comes with the hand-off step.

const KIND: Record<TimbreSource['kind'], string> = { tokens: 'Token file', package: 'Package', folder: 'Element folder', storybook: 'Storybook' }

function health(s: TimbreSource): { text: string; tag: { type: 'green' | 'red' | 'gray'; label: string } } {
  const problems = s.summary.problems ?? 0
  const tag = s.kind === 'storybook' ? { type: 'gray' as const, label: 'Link only' } : problems ? { type: 'red' as const, label: problems === 1 ? '1 problem' : `${problems} problems` } : { type: 'green' as const, label: 'Read cleanly' }
  if (s.kind === 'storybook') return { text: 'Saved for people to open. Harmonic does not fetch it.', tag }
  if (s.kind === 'tokens') return { text: `${s.summary.read ?? 0} tokens read`, tag }
  return { text: `${s.summary.components ?? 0} elements${s.summary.version ? `, version ${s.summary.version}` : ''}`, tag }
}

// Settings, Apps, Harmonic: the section for where the design system comes from. Imports are rare (once at setup, then tweaked in releases), so they live here and not among the design system's tabs.
export function SourcesSection() {
  const me = useMe()
  const access = me.data?.timbre ?? null
  const navigate = useNavigate()
  const sources = useTimbreSources(!!access)
  const add = useAddTimbreStorybook()
  const remove = useRemoveTimbreSource()
  const [name, setName] = useState('Storybook')
  const [url, setUrl] = useState('')
  if (!me.data) return null
  if (!access) return null
  const canEdit = access === 'owner' || access === 'edit'
  const data = sources.data
  const current = data?.current ?? null
  return (
    <>
      <p className={styles.intro}>Where your design system comes from: the token files, packages and element folders an import read, and links people use. Your code stays on your machines; only the results of reading it come here.</p>
      {sources.isError && <InlineNotification hideCloseButton lowContrast kind="error" title="Could not load" subtitle={friendlyMessage(sources.error)} />}
      {!data ? (
        <SkeletonRegion label="Loading sources"><SkeletonList rows={4} /></SkeletonRegion>
      ) : (
        <>
          <section className={styles.band} aria-labelledby="sources-current" data-testid="sources-current">
            <div className={styles.bandText}>
              <h2 id="sources-current" className={styles.heading}>In use</h2>
              {current ? (
                <p className={styles.body}>{SYSTEM_NAME(current.system)}, imported {when(current.submittedAt ?? current.uploadedAt)}: {current.tokenCount} tokens and {current.componentCount} elements. <Link to={`/settings/apps/import/${current.id}?step=tokens`}>See what was imported</Link></p>
              ) : (
                <p className={styles.body}>Nothing is imported yet: the design system is Harmonic’s core, with any changes made on the Design system page.</p>
              )}
            </div>
            {canEdit && <Button kind="primary" size="md" data-testid="sources-import" onClick={() => navigate('/settings/apps/import')}>{current ? 'Import again' : 'Import your design system'}</Button>}
          </section>

          <section className={styles.section} aria-labelledby="sources-list">
            <h2 id="sources-list" className={styles.heading}>Connected</h2>
            {data.sources.length === 0 ? (
              <EmptyNote>No sources yet. An import adds the token files, packages and folders it read; a Storybook link can be added below.</EmptyNote>
            ) : (
              <TableContainer className={`${table.table} ${table.compact} ${styles.table}`}>
                <Table size="md" aria-label="Connected sources" data-testid="sources-table">
                  <TableHead>
                    <TableRow>
                      <TableHeader>Source</TableHeader>
                      <TableHeader>Kind</TableHeader>
                      <TableHeader>Health</TableHeader>
                      <TableHeader>Last read</TableHeader>
                      {canEdit && <TableHeader><span className={styles.sr}>Actions</span></TableHeader>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.sources.map((s) => {
                      const h = health(s)
                      return (
                        <TableRow key={s.id} data-testid={`source-${s.kind}-${s.name}`}>
                          <TableCell>{s.url ? <a href={s.url} target="_blank" rel="noreferrer noopener">{s.name}</a> : <span className={styles.code}>{s.name}</span>}</TableCell>
                          <TableCell>{KIND[s.kind]}</TableCell>
                          <TableCell><span className={styles.health}><Tag type={h.tag.type} size="sm">{h.tag.label}</Tag><span>{h.text}</span></span></TableCell>
                          <TableCell>{s.kind === 'storybook' ? `Added ${when(s.updatedAt)}` : s.lastImportedAt ? when(s.lastImportedAt) : 'Not yet'}</TableCell>
                          {canEdit && (
                            <TableCell>
                              <Button kind="ghost" size="sm" disabled={remove.isPending} data-testid={`source-remove-${s.id}`} onClick={() => remove.mutate(s.id)}>Remove</Button>
                            </TableCell>
                          )}
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </section>

          <section className={styles.section} aria-labelledby="sources-add">
            <h2 id="sources-add" className={styles.heading}>Add a source</h2>
            <div className={styles.cards}>
              <Tile className={styles.card}>
                <h3 className={styles.cardTitle}>Tokens and elements</h3>
                <p className={styles.body}>Read on your machine by <span className={styles.code}>design-rules import</span>: DTCG JSON, CSS variables or a Tailwind v4 theme, an installed package and a folder of elements. Upload what it writes.</p>
                {canEdit && <Button kind="tertiary" size="md" onClick={() => navigate('/settings/apps/import')}>Import</Button>}
              </Tile>
              <Tile className={styles.card}>
                <h3 className={styles.cardTitle}>Storybook</h3>
                <p className={styles.body}>A link people can open from here. Harmonic saves it and never fetches it.</p>
                {canEdit && (
                  <form className={styles.form} onSubmit={(e) => { e.preventDefault(); add.mutate({ name, url }, { onSuccess: () => setUrl('') }) }}>
                    <TextInput id="storybook-name" labelText="Name" size="md" value={name} onChange={(e) => setName(e.target.value)} />
                    <TextInput id="storybook-url" labelText="Link" placeholder="https://" size="md" value={url} invalid={add.isError} invalidText={add.isError ? friendlyMessage(add.error) : ''} onChange={(e) => { add.reset(); setUrl(e.target.value) }} data-testid="storybook-url" />
                    <Button kind="tertiary" size="md" type="submit" disabled={!url.trim() || !name.trim() || add.isPending} data-testid="storybook-save">Save link</Button>
                  </form>
                )}
              </Tile>
              <Tile className={styles.card} data-testid="sources-github">
                <div className={styles.titleRow}><h3 className={styles.cardTitle}>GitHub repository</h3><Tag type="outline" size="sm">Comes with hand-off</Tag></div>
                <p className={styles.body}>Connecting a repository arrives with hand-off, when an approved prototype opens a pull request in your repo through a narrow GitHub App. Until then, run the import where your code is.</p>
              </Tile>
            </div>
          </section>

          {data.imports.length > 0 && (
            <section className={styles.section} aria-labelledby="sources-imports">
              <h2 id="sources-imports" className={styles.heading}>Imports</h2>
              <ul className={styles.list} data-testid="sources-imports">
                {data.imports.map((i) => (
                  <li key={i.id} className={styles.listItem}>
                    <Link to={`/settings/apps/import/${i.id}?step=tokens`}>{SYSTEM_NAME(i.system)}, {when(i.uploadedAt)}</Link>
                    <span className={styles.meta}>{i.tokenCount} tokens, {i.componentCount} elements{i.uploadedBy ? `, uploaded by ${i.uploadedBy}` : ''}</span>
                    {i.status === 'submitted' ? <Tag type="green" size="sm">Submitted</Tag> : i.problems ? <Tag type="red" size="sm">{i.problems === 1 ? '1 problem' : `${i.problems} problems`}</Tag> : <Tag type="cool-gray" size="sm">Not submitted</Tag>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  )
}
