import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DiscoverSettings } from './DiscoverSettings'
import {
  installDiscoverBridge,
  testDiscoverStatus,
} from './discoverTestFixtures'

afterEach(() => {
  cleanup()
  Object.defineProperty(window, 'discweaveDesktop', {
    configurable: true,
    value: undefined,
  })
})

describe('Recommendation settings', () => {
  it('requires an explicit key save and metadata opt-in without persisting the entry in browser storage', async () => {
    const bridge = installDiscoverBridge({
      status: vi
        .fn()
        .mockResolvedValue(
          testDiscoverStatus({ configured: false, consented: false }),
        ),
    })
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    await waitFor(() => expect(screen.getByLabelText('API key')).toBeEnabled())
    expect(screen.getByText(/up to 40 rated examples/)).toHaveTextContent(
      'up to 20 recently shown or dismissed',
    )
    expect(screen.getByText(/up to 40 rated examples/)).toHaveTextContent(
      'selected release or track',
    )
    expect(screen.getByRole('checkbox')).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()
    await user.type(screen.getByLabelText('API key'), 'test-secret-not-real')
    expect(bridge.save).not.toHaveBeenCalled()
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(bridge.save).toHaveBeenCalledWith({
      provider: 'openai',
      apiKey: 'test-secret-not-real',
      model: 'gpt-6-luna',
      consented: true,
    })
    expect(screen.getByLabelText('API key')).toHaveValue('')
    expect(storage).not.toHaveBeenCalled()
    storage.mockRestore()
  })

  it('shows session-only storage honestly and tests only the saved connection', async () => {
    const bridge = installDiscoverBridge({
      status: vi
        .fn()
        .mockResolvedValue(testDiscoverStatus({ storage: 'session' })),
    })
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    expect(await screen.findByText(/Session only/)).toBeVisible()
    await user.click(screen.getByText('Request limits and connection checks'))
    expect(screen.getByText(/per app session/)).toBeVisible()
    expect(
      screen.getByText(/cancelled generations may still be billed/i),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(bridge.test).toHaveBeenCalledTimes(1)
    expect(bridge.generate).not.toHaveBeenCalled()
    expect(await screen.findByText('Connection verified.')).toBeVisible()
  })

  it('removes the key and resets configured state without displaying the secret', async () => {
    const bridge = installDiscoverBridge()
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Remove key' })).toBeEnabled(),
    )
    await user.click(screen.getByRole('button', { name: 'Remove key' }))
    expect(bridge.remove).toHaveBeenCalledWith({ provider: 'openai' })
    expect(await screen.findByText('OpenAI connection removed.')).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Test connection' }),
    ).toBeDisabled()
    expect(screen.getByLabelText('API key')).toHaveValue('')
  })

  it('clears the key after a failed save and does not expose provider error contents', async () => {
    const bridge = installDiscoverBridge({
      save: vi
        .fn()
        .mockRejectedValue(new Error('provider returned test-secret-not-real')),
    })
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    await waitFor(() => expect(screen.getByLabelText('API key')).toBeEnabled())
    await user.type(screen.getByLabelText('API key'), 'test-secret-not-real')
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(bridge.save).toHaveBeenCalledTimes(1)
    expect(
      await screen.findByText(/operation could not be completed/),
    ).toBeVisible()
    expect(screen.getByLabelText('API key')).toHaveValue('')
    expect(screen.queryByText(/provider returned/)).not.toBeInTheDocument()
  })

  it('does not offer browser key input when the secure desktop bridge is absent', () => {
    render(<DiscoverSettings />)
    expect(screen.getByText(/No key is stored by this browser/)).toBeVisible()
    expect(screen.queryByLabelText('API key')).not.toBeInTheDocument()
  })

  it('allows revoking consent while retaining the configured key', async () => {
    const bridge = installDiscoverBridge()
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    await waitFor(() => expect(screen.getByRole('checkbox')).toBeChecked())
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(bridge.save).toHaveBeenCalledWith({
      provider: 'openai',
      apiKey: '',
      model: 'gpt-6-luna',
      consented: false,
    })
  })
  it('keeps material data, billing and retention disclosure visible before explicit consent', async () => {
    installDiscoverBridge({
      status: vi
        .fn()
        .mockResolvedValue(testDiscoverStatus({ consented: false })),
    })
    render(<DiscoverSettings />)
    const consent = await screen.findByRole('checkbox', {
      name: 'I allow Discover to send this metadata to OpenAI when I generate recommendations.',
    })
    await waitFor(() => expect(consent).toBeEnabled())
    const disclosure = screen.getByText(/up to 40 rated examples/)
    const billing = screen.getByText(/provider abuse-monitoring retention/)
    expect(disclosure).toBeVisible()
    expect(disclosure).toHaveTextContent(
      'No audio, local paths, notes, account details or feedback labels',
    )
    expect(billing).toBeVisible()
    expect(billing).toHaveTextContent('OpenAI bills actual usage')
    expect(billing).toHaveTextContent(
      'cancelled generations may still be billed',
    )
    expect(
      disclosure.compareDocumentPosition(consent) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      billing.compareDocumentPosition(consent) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(consent).toHaveAccessibleDescription(
      /up to 40 rated examples.*Paid API usage.*retention/,
    )
    expect(consent).not.toBeChecked()
    expect(
      screen
        .getByText('Request limits and connection checks')
        .closest('details'),
    ).not.toHaveAttribute('open')
  })

  it('groups compact connection controls separately from sharing and shows the provider as static text', async () => {
    installDiscoverBridge()
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    expect(await screen.findByText('Connection ready')).toBeVisible()
    expect(
      screen.getByRole('region', { name: 'Provider connection' }),
    ).toBeVisible()
    expect(
      screen.getByRole('region', { name: 'Data sharing and consent' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Provider: OpenAI')).toHaveTextContent(
      'OpenAI',
    )
    expect(screen.getByRole('combobox', { name: 'Provider' })).toHaveValue(
      'openai',
    )
    expect(screen.getByRole('textbox', { name: 'Model' })).toBeEnabled()
    expect(screen.getByLabelText('API key')).toHaveAttribute('type', 'password')
    await user.click(screen.getByText('Request limits and connection checks'))
    expect(
      screen.getByText(/Test connection checks model access/),
    ).toBeVisible()
    expect(
      screen.getByText(/Test connection checks model access/),
    ).toHaveTextContent('does not generate recommendations')
  })

  it('switches to OpenRouter with its own key, model and consent wording', async () => {
    const bridge = installDiscoverBridge()
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    const providerSelect = await screen.findByRole('combobox', {
      name: 'Provider',
    })
    await waitFor(() => expect(providerSelect).toBeEnabled())
    await user.selectOptions(providerSelect, 'openrouter')
    expect(screen.getByRole('textbox', { name: 'Model' })).toHaveValue(
      'openai/gpt-6-luna',
    )
    const consent = screen.getByRole('checkbox', {
      name: 'I allow Discover to send this metadata to OpenRouter when I generate recommendations.',
    })
    expect(consent).not.toBeChecked()
    expect(screen.getByText(/OpenRouter bills actual usage/)).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Test connection' }),
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()
    expect(
      screen.getByText(/Saving makes OpenRouter the provider/),
    ).toBeVisible()
    await user.type(screen.getByLabelText('API key'), 'sk-or-not-real')
    await user.click(consent)
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(bridge.save).toHaveBeenCalledWith({
      provider: 'openrouter',
      apiKey: 'sk-or-not-real',
      model: 'openai/gpt-6-luna',
      consented: true,
    })
  })

  it('configures a keyless custom OpenAI-compatible endpoint named by its host', async () => {
    const bridge = installDiscoverBridge()
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    const providerSelect = await screen.findByRole('combobox', {
      name: 'Provider',
    })
    await waitFor(() => expect(providerSelect).toBeEnabled())
    await user.selectOptions(providerSelect, 'custom')
    await user.type(
      screen.getByLabelText('Endpoint URL'),
      'http://localhost:11434/v1',
    )
    await user.type(screen.getByRole('textbox', { name: 'Model' }), 'llama3.2')
    expect(screen.getByLabelText('API key')).toHaveAttribute(
      'placeholder',
      'Optional for local servers; a saved key is not reused for a new URL',
    )
    await user.click(
      screen.getByRole('checkbox', {
        name: 'I allow Discover to send this metadata to localhost:11434 when I generate recommendations.',
      }),
    )
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(bridge.save).toHaveBeenCalledWith({
      provider: 'custom',
      apiKey: '',
      model: 'llama3.2',
      consented: true,
      baseUrl: 'http://localhost:11434/v1',
    })
  })

  it('requires fresh consent when the custom endpoint URL changes', async () => {
    const saved = testDiscoverStatus()
    installDiscoverBridge({
      status: vi.fn().mockResolvedValue({
        ...saved,
        providers: {
          ...saved.providers,
          custom: {
            configured: true,
            model: 'llama3.2',
            consented: true,
            baseUrl: 'https://llm.example.com/v1',
          },
        },
      }),
    })
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    const providerSelect = await screen.findByRole('combobox', {
      name: 'Provider',
    })
    await waitFor(() => expect(providerSelect).toBeEnabled())
    await user.selectOptions(providerSelect, 'custom')
    expect(screen.getByRole('checkbox')).toBeChecked()
    const url = screen.getByLabelText('Endpoint URL')
    await user.clear(url)
    await user.type(url, 'https://other.example.com/v1')
    expect(screen.getByRole('checkbox')).not.toBeChecked()
  })
})

describe('Recommendation settings consent guidance', () => {
  it('explains and highlights missing consent instead of testing the connection', async () => {
    const bridge = installDiscoverBridge({
      status: vi.fn().mockResolvedValue(
        testDiscoverStatus({
          provider: 'openrouter',
          model: 'qwen/qwen4-35b-a3b',
          consented: false,
        }),
      ),
    })
    const user = userEvent.setup()
    const { container } = render(<DiscoverSettings />)
    expect(await screen.findByText('Consent required')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(bridge.test).not.toHaveBeenCalled()
    expect(
      screen.getByText(/Metadata sharing with OpenRouter is not allowed yet/),
    ).toBeVisible()
    const checkbox = screen.getByRole('checkbox')
    await waitFor(() => expect(checkbox).toHaveFocus())
    expect(
      container.querySelector('.discover-settings-consent-box'),
    ).toHaveAttribute('data-attention', 'true')
    await user.click(checkbox)
    expect(
      container.querySelector('.discover-settings-consent-box'),
    ).toHaveAttribute('data-attention', 'false')
    expect(checkbox).toHaveAccessibleDescription(/Save settings to apply\./)
  })

  it('warns after saving without consent that Discover stays off', async () => {
    installDiscoverBridge({
      status: vi
        .fn()
        .mockResolvedValue(testDiscoverStatus({ consented: false })),
      save: vi.fn().mockResolvedValue(testDiscoverStatus({ consented: false })),
    })
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Save settings' }),
      ).toBeEnabled(),
    )
    await user.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(
      await screen.findByText(
        /Discover stays off until you allow metadata sharing with OpenAI/,
      ),
    ).toBeVisible()
  })

  it('shows a specific provider error from the connection test', async () => {
    installDiscoverBridge({
      test: vi
        .fn()
        .mockRejectedValue(
          new Error(
            "Error invoking remote method 'discweave:discover:test': Error: AI provider rejected the API key",
          ),
        ),
    })
    const user = userEvent.setup()
    render(<DiscoverSettings />)
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Test connection' }),
      ).toBeEnabled(),
    )
    await user.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(
      await screen.findByText(
        'OpenAI rejected the API key. Check the key and model in Recommendation settings.',
      ),
    ).toBeVisible()
  })
})
