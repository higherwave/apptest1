import { Navigate, useLocation } from 'react-router-dom'
import { useMe } from '../../api/hooks'
import { TimbreNotFound, TimbreOff } from './TimbreNotFound'
import { WorkListPage } from './WorkListPage'

// Harmonic's first page is Current work (2026-12-24, David): the designs in progress are what people open Harmonic for. Where a deployment does not have
// Current work, the first page is the Design system instead. Links made before the page existed (/timbre?item=..., ?slot=..., ?panel=approval in an approval
// email) meant the design system: they go on to it.
const DESIGN_SYSTEM_PARAMS = ['item', 'slot', 'pattern', 'panel', 'tab', 'group', 'component', 'system', 'state']

export function TimbreHome() {
  const me = useMe()
  const { search } = useLocation()
  if (!me.data) return null
  const params = new URLSearchParams(search)
  if (DESIGN_SYSTEM_PARAMS.some((k) => params.has(k))) return <Navigate to={`/timbre/system${search}`} replace />
  if (!me.data.timbre) return me.data.role === 'owner' && me.data.via !== 'anonymous' ? <TimbreOff /> : <TimbreNotFound />
  if (!me.data.currentWork) return <Navigate to="/timbre/system" replace />
  return <WorkListPage />
}

// The list used to live at /timbre/work; its filters carry over.
export function WorkIndexRedirect() {
  const { search } = useLocation()
  return <Navigate to={`/timbre${search}`} replace />
}
