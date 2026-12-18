import type { ReleaseImportSession } from '../catalog/catalogApi'

export function SessionMetrics({
  errors,
  session,
  warnings,
}: Readonly<{
  errors: number
  session: ReleaseImportSession
  warnings: number
}>) {
  const loose = session.looseFileCandidateCount ?? 0
  return (
    <dl className="imports-session-metrics">
      <SessionMetric label="drafts" value={session.draftCount} />
      <SessionMetric label="tracks" value={session.trackCount} />
      <SessionMetric label="loose" tone="amber" value={loose} />
      <SessionMetric label="ignored" value={session.ignoredFileCount} />
      <SessionMetric label="warnings" tone="amber" value={warnings} />
      <SessionMetric label="errors" tone="red" value={errors} />
    </dl>
  )
}

function SessionMetric({
  label,
  tone,
  value,
}: Readonly<{ label: string; tone?: 'amber' | 'red'; value: number }>) {
  return (
    <div className={tone && value > 0 ? `is-${tone}` : undefined}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
