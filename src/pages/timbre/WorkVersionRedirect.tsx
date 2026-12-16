import { Navigate, useParams, useSearchParams } from 'react-router-dom'
import { useWorkVersion } from '../../api/hooks'
import { TimbreNotFound } from './TimbreNotFound'

// A link to a version's approval (an email, the bell, the Approvals page) names the version; the page is the design's. Finds the design and opens it on that version.
export function WorkVersionRedirect() {
  const { versionId } = useParams()
  const [params] = useSearchParams()
  const v = useWorkVersion(versionId)
  if (v.isError) return <TimbreNotFound />
  if (!v.data) return null
  const next = new URLSearchParams({ v: String(v.data.number) })
  const panel = params.get('panel')
  if (panel) next.set('panel', panel)
  return <Navigate replace to={`/timbre/work/${v.data.designId}?${next.toString()}`} />
}
