import { Navigate, useSearchParams } from 'react-router-dom'
import { friendlyMessage } from '../../api/client'
import { useCaseBriefs, useCaseStudies } from '../../api/hooks'
import { CaseStudiesView } from './CaseStudiesView'

// Container: a card for each analysed project (its brief) and for each case study written by hand. An old link to a project's row (?project=) goes to its page.
export function CaseStudiesPage() {
  const [params] = useSearchParams()
  const cases = useCaseStudies()
  const briefs = useCaseBriefs()
  const error = cases.error ?? briefs.error
  const state = cases.isError || briefs.isError ? 'error' : cases.isPending || briefs.isPending ? 'loading' : (cases.data ?? []).length + (briefs.data ?? []).length === 0 ? 'empty' : 'ready'
  const project = params.get('project')
  if (project) return <Navigate to={`/measure/case-studies/p/${encodeURIComponent(project)}`} replace />
  return <CaseStudiesView state={state} cases={cases.data ?? []} briefs={briefs.data ?? []} errorText={error ? friendlyMessage(error) : undefined} />
}
