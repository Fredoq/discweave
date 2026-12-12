import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UpdateBanner } from './UpdateBanner'
import type { UpdateCheckResult } from './updateCheckTypes'

const available: UpdateCheckResult = {
  status: 'update-available',
  currentVersion: '1.24.10',
  latestVersion: '1.25.0',
  releaseUrl: 'https://github.com/Fredoq/discweave/releases/tag/v1.25.0',
}

function installBridge(result: UpdateCheckResult | Error) {
  const check = vi.fn(() =>
    result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
  )
  globalThis.discweaveDesktop = {
    updates: { check },
  } as unknown as Window['discweaveDesktop']
  return check
}

describe('UpdateBanner', () => {
  afterEach(() => {
    globalThis.discweaveDesktop = undefined
    localStorage.clear()
  })

  it('shows the newer version with a link to its release page', async () => {
    installBridge(available)
    render(<UpdateBanner />)

    const banner = await screen.findByRole('complementary', {
      name: 'App update',
    })
    expect(banner).toHaveTextContent(
      'DiscWeave 1.25.0 is available. You are using 1.24.10.',
    )
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute(
      'href',
      available.status === 'update-available' ? available.releaseUrl : '',
    )
  })

  it('stays hidden for that version after it is dismissed', async () => {
    installBridge(available)
    const { unmount } = render(<UpdateBanner />)

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Dismiss DiscWeave 1.25.0 update',
      }),
    )
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    unmount()

    const check = installBridge(available)
    render(<UpdateBanner />)
    await waitFor(() => expect(check).toHaveBeenCalled())
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  })

  it('shows a later version even after an older one was dismissed', async () => {
    localStorage.setItem('discweave.updates.dismissedVersion', '1.24.11')
    installBridge(available)
    render(<UpdateBanner />)

    expect(
      await screen.findByRole('complementary', { name: 'App update' }),
    ).toBeInTheDocument()
  })

  it.each<UpdateCheckResult | Error>([
    { status: 'up-to-date', currentVersion: '1.25.0' },
    { status: 'unavailable' },
    new Error('offline'),
  ])('renders nothing when no update is available (%#)', async (result) => {
    const check = installBridge(result)
    const { container } = render(<UpdateBanner />)

    await waitFor(() => expect(check).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing in the web app without a desktop bridge', () => {
    const { container } = render(<UpdateBanner />)
    expect(container).toBeEmptyDOMElement()
  })
})
