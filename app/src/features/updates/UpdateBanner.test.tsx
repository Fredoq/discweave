import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UpdateBanner } from './UpdateBanner'
import type { UpdateCheckResult } from './updateCheckTypes'

const releaseUrl = 'https://github.com/Fredoq/discweave/releases/tag/v1.25.0'
const available: UpdateCheckResult = {
  status: 'update-available',
  currentVersion: '1.24.10',
  latestVersion: '1.25.0',
  releaseUrl,
}

function installBridge(result: UpdateCheckResult | Error) {
  const check = vi.fn(() =>
    result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
  )
  const dismiss = vi.fn(() => Promise.resolve())
  globalThis.discweaveDesktop = {
    updates: { check, dismiss },
  } as unknown as Window['discweaveDesktop']
  return { check, dismiss }
}

describe('UpdateBanner', () => {
  afterEach(() => {
    globalThis.discweaveDesktop = undefined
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
      releaseUrl,
    )
  })

  it('announces the update in a status region mounted before the check resolves', async () => {
    installBridge(available)
    render(<UpdateBanner />)

    const status = screen.getByRole('status')
    expect(status).toBeEmptyDOMElement()
    await waitFor(() =>
      expect(status).toHaveTextContent(
        'DiscWeave 1.25.0 is available. You are using 1.24.10.',
      ),
    )
  })

  it('hides the banner and saves the dismissed version', async () => {
    const { dismiss } = installBridge(available)
    render(<UpdateBanner />)

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Dismiss DiscWeave 1.25.0 update',
      }),
    )
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(dismiss).toHaveBeenCalledWith('1.25.0')
  })

  it.each<UpdateCheckResult | Error>([
    { status: 'up-to-date', currentVersion: '1.25.0' },
    { status: 'dismissed', currentVersion: '1.24.10' },
    { status: 'unavailable' },
    new Error('offline'),
  ])('shows no banner when no update is available (%#)', async (result) => {
    const { check } = installBridge(result)
    render(<UpdateBanner />)

    await waitFor(() => expect(check).toHaveBeenCalled())
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('renders nothing in the web app without a desktop bridge', () => {
    const { container } = render(<UpdateBanner />)
    expect(container).toBeEmptyDOMElement()
  })
})
