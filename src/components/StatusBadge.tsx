import { statusKey, type UnitStatus } from '@/lib/status'
import type { T } from '@/lib/i18n'

export function StatusBadge({ status, t }: { status: UnitStatus; t: T }) {
  return <span className={`badge s-${status}`}>{t(statusKey[status])}</span>
}
