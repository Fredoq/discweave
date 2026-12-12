export type UpdateCheckResult =
  | { status: 'unavailable' }
  | { status: 'up-to-date'; currentVersion: string }
  | {
      status: 'update-available'
      currentVersion: string
      latestVersion: string
      releaseUrl: string
    }

export type AvailableUpdate = Extract<
  UpdateCheckResult,
  { status: 'update-available' }
>
