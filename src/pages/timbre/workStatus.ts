// Current work's design statuses (David, 2026-12-15) in words and tag colours. Final is a separate flag (slice 6), not a status.
import type { WorkStatus } from '../../api/client'

export const WORK_STATUS_LABEL: Record<WorkStatus, string> = { exploring: 'Exploring', in_review: 'In review', set_aside: 'Set aside' }
export const WORK_STATUS_TAG: Record<WorkStatus, 'outline' | 'blue' | 'gray'> = { exploring: 'outline', in_review: 'blue', set_aside: 'gray' }
export const WORK_STATUSES = Object.keys(WORK_STATUS_LABEL) as WorkStatus[]
