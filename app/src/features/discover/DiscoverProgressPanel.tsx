import { Check, Disc3, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { DiscoverMode, DiscoverStage } from './discoverTypes'
import type { DiscoverProgress } from './useDiscover'
import './discover-progress.css'

const STAGES: readonly DiscoverStage[] = [
  'catalog',
  'profile',
  'model',
  'verify',
]
const SLOW_AFTER_SECONDS = 45
const SKELETON_ROWS = 6

type StepState = 'done' | 'active' | 'pending'

export function DiscoverProgressPanel({
  progress,
  mode,
  destination,
  model,
  timeoutSeconds,
}: Readonly<{
  progress: DiscoverProgress
  mode: DiscoverMode
  destination: string
  model: string
  timeoutSeconds: number
}>) {
  const elapsed = useElapsedSeconds(progress.startedAt)
  const activeIndex = STAGES.indexOf(progress.stage)
  const steps = STAGES.map((stage, index) => {
    let state: StepState = 'pending'
    if (index < activeIndex) state = 'done'
    if (index === activeIndex) state = 'active'
    return {
      stage,
      state,
      ...stepCopy(stage, state, progress, destination, model),
    }
  })
  const active = steps[activeIndex] ?? steps[0]

  return (
    <>
      <section
        className="panel discover-progress"
        aria-label="Generation progress"
        aria-busy="true"
      >
        <header className="discover-progress-header">
          <span className="discover-progress-disc" aria-hidden="true">
            <Disc3 size={24} strokeWidth={1.5} />
          </span>
          <div>
            <h2>Finding releases for you</h2>
            <p className="discover-muted">
              {mode === 'adventurous' ? 'Adventurous' : 'Familiar'} ·{' '}
              {destination}
              {model ? ` · ${model}` : ''}
            </p>
          </div>
          <span className="discover-progress-elapsed">
            <span className="visually-hidden">Elapsed time </span>
            <time dateTime={`PT${elapsed}S`}>{formatElapsed(elapsed)}</time>
          </span>
        </header>
        <div className="discover-progress-bar" aria-hidden="true">
          {steps.map((step) => (
            <span key={step.stage} data-state={step.state} />
          ))}
        </div>
        <ol className="discover-progress-steps">
          {steps.map((step) => (
            <li
              key={step.stage}
              data-state={step.state}
              aria-current={step.state === 'active' ? 'step' : undefined}
            >
              <span className="discover-progress-icon" aria-hidden="true">
                <StepIcon state={step.state} />
              </span>
              <span className="discover-progress-text">
                <strong>{step.label}</strong>
                {step.detail ? (
                  <span className="discover-muted">{step.detail}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
        <p className="visually-hidden" aria-live="polite">
          {active.label}
        </p>
        {elapsed >= SLOW_AFTER_SECONDS ? (
          <p className="discover-muted discover-progress-slow">
            Some models need longer; Discover waits up to{' '}
            {Math.round(timeoutSeconds / 60)} minutes. You can cancel at any
            time and previous results stay unchanged.
          </p>
        ) : null}
      </section>
      <DiscoverResultsSkeleton />
    </>
  )
}

function StepIcon({ state }: Readonly<{ state: StepState }>) {
  if (state === 'done') return <Check size={14} strokeWidth={2.25} />
  if (state === 'active')
    return (
      <LoaderCircle
        className="discover-progress-spin"
        size={14}
        strokeWidth={2.25}
      />
    )
  return <span className="discover-progress-dot" />
}

function stepCopy(
  stage: DiscoverStage,
  state: StepState,
  progress: DiscoverProgress,
  destination: string,
  model: string,
) {
  switch (stage) {
    case 'catalog':
      return {
        label: 'Check the Discogs connection',
        detail: state === 'active' ? 'Every suggestion is verified there.' : '',
      }
    case 'profile':
      return {
        label: 'Read your ratings',
        detail: profileDetail(state, progress.examples),
      }
    case 'model':
      return {
        label: `Ask ${destination} for ideas`,
        detail: modelDetail(state, progress.leads, model),
      }
    default:
      return {
        label: 'Verify releases on Discogs',
        detail:
          state === 'active'
            ? `Matching ${countLabel(progress.leads, 'suggestion')} and removing owned, Wanted and recently shown releases.`
            : '',
      }
  }
}

function profileDetail(state: StepState, examples: number | undefined) {
  if (state === 'active')
    return 'Collecting Overall ratings and standout marks.'
  if (state === 'done' && examples !== undefined)
    return `${countLabel(examples, 'rated example')} prepared.`
  return ''
}

function modelDetail(
  state: StepState,
  leads: number | undefined,
  model: string,
) {
  if (state === 'active')
    return `Waiting for ${model || 'the model'}. This is usually the longest step.`
  if (state === 'done' && leads !== undefined)
    return `${countLabel(leads, 'suggestion')} received.`
  return ''
}

function countLabel(count: number | undefined, noun: string) {
  if (count === undefined) return `the ${noun}s`
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function formatElapsed(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}

function useElapsedSeconds(startedAt: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [startedAt])
  return Math.max(0, Math.floor((now - startedAt) / 1000))
}

function DiscoverResultsSkeleton() {
  return (
    <div className="discover-results discover-skeleton" aria-hidden="true">
      <div className="panel discover-list-panel">
        <ul className="discover-list">
          {Array.from({ length: SKELETON_ROWS }, (_, index) => (
            <li key={index} className="discover-skeleton-row">
              <span className="discover-skeleton-line" data-size="title" />
              <span className="discover-skeleton-line" data-size="artist" />
              <span className="discover-skeleton-line" data-size="meta" />
            </li>
          ))}
        </ul>
      </div>
      <div className="panel discover-detail discover-skeleton-detail">
        <span className="discover-skeleton-block" />
        <span className="discover-skeleton-line" data-size="title" />
        <span className="discover-skeleton-line" data-size="artist" />
        <span className="discover-skeleton-line" data-size="body" />
        <span className="discover-skeleton-line" data-size="body" />
        <span className="discover-skeleton-line" data-size="meta" />
      </div>
    </div>
  )
}
