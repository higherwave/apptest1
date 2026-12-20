import { useState } from 'react'
import { Button, InlineNotification, Tag } from '@carbon/react'
import { ChevronLeft, Download } from '@carbon/icons-react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { download, friendlyMessage } from '../../api/client'
import { useCaseBriefs, useCaseStudies } from '../../api/hooks'
import { usePeek } from '../../peek/context'
import { SkeletonCard, SkeletonRegion } from '../../components/Skeletons'
import timbre from '../timbre/Timbre.module.scss'
import { CaseSheet } from './CaseSheet'
import { entriesOf } from './caseEntries'

// One case study (the layout of a prototype's page, 2026-12-20): what kind it is above the title, the one-line outcome, the facts and the actions (Download PDF, Copy prompt), the
// themes it was based on, then the storyboard sheet enlarged: the same sheet the PDF carries.
export function CaseStudyDetailPage() {
  const { kind, id } = useParams()
  const peek = usePeek()
  const cases = useCaseStudies()
  const briefs = useCaseBriefs()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<'copied' | 'failed' | null>(null)
  if (kind !== 'p' && kind !== 'c') return <Navigate to="/measure/case-studies" replace />
  const loading = cases.isPending || briefs.isPending
  const entry = entriesOf(briefs.data ?? [], cases.data ?? []).find((e) => e.kind === kind && e.id === id)
  if (!loading && !entry) return <Navigate to="/measure/case-studies" replace />
  return (
    <div className={timbre.page}>
      <div><Link to="/measure/case-studies" className={timbre.protoBack} data-testid="case-back"><ChevronLeft size={20} aria-hidden />Case studies</Link></div>
      {!entry && <SkeletonRegion label="Loading the case study"><SkeletonCard lines={4} /></SkeletonRegion>}
      {entry && (
        <>
          <header className={timbre.protoHead}>
            <div className={timbre.protoHeadText}>
              <p className={timbre.protoEyebrow}>{entry.kind === 'p' ? 'From a project' : 'Written up'}</p>
              <h1 className={timbre.protoTitle} data-testid="case-title">{entry.sheet.title}</h1>
              {entry.sheet.outcome && <p className={timbre.protoSummary} data-testid="case-outcome">{entry.sheet.outcome}</p>}
            </div>
            <div className={timbre.protoBar}>
              <div className={timbre.protoMeta}>
                {entry.sheet.kicker && <span>{entry.sheet.kicker}</span>}
                {entry.study && entry.study.opportunities > 0 && <Tag size="sm" type="purple">{entry.study.opportunities} {entry.study.opportunities === 1 ? 'opportunity' : 'opportunities'} still open</Tag>}
              </div>
              <div className={timbre.actions}>
                <Button
                  kind="tertiary"
                  size="md"
                  data-testid="case-copy"
                  title="Copy a prompt to paste into an AI tool such as Claude Design, which can use it to build a presentation for this case study."
                  onClick={async () => setCopied(await navigator.clipboard.writeText(entry.prompt).then(() => 'copied' as const, () => 'failed' as const))}
                >
                  Copy prompt
                </Button>
                <Button
                  kind="primary"
                  size="md"
                  renderIcon={Download}
                  disabled={busy}
                  data-testid="case-pdf"
                  onClick={async () => {
                    setBusy(true)
                    setError(null)
                    try {
                      await download(entry.pdfPath)
                    } catch (err) {
                      setError(friendlyMessage(err))
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  {busy ? 'Making the PDF…' : 'Download PDF'}
                </Button>
              </div>
            </div>
            <p role="status" className={timbre.protoEmpty}>{copied === 'copied' ? 'Copied: paste it into an AI tool.' : copied === 'failed' ? 'Your browser would not copy it.' : ''}</p>
          </header>
          {error && <InlineNotification hideCloseButton lowContrast kind="error" title="The PDF could not be made" subtitle={error} />}
          {entry.study && entry.study.themes.length > 0 && (
            <section className={timbre.protoCard} aria-labelledby="case-based-on" data-testid="case-based-on">
              <h2 id="case-based-on" className={timbre.protoCardTitle}>Based on these themes</h2>
              <div className={timbre.tagRow}>
                {entry.study.themes.map((t) => <Button key={t.id} kind="tertiary" size="sm" onClick={() => peek.open({ kind: 'theme', id: t.id })}>{t.title}</Button>)}
              </div>
            </section>
          )}
          <CaseSheet sheet={entry.sheet} />
        </>
      )}
    </div>
  )
}
