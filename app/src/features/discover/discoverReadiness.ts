import type { DiscoverStatus } from './discoverTypes'

export type DiscoverReadiness =
  | 'unavailable'
  | 'loading'
  | 'setup'
  | 'consent'
  | 'ready'

export function discoverReadiness(
  available: boolean,
  status: DiscoverStatus | null,
): DiscoverReadiness {
  if (!available) return 'unavailable'
  if (!status) return 'loading'
  if (!status.configured) return 'setup'
  return status.consented ? 'ready' : 'consent'
}
