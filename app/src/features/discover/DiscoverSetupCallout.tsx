import { ShieldCheck, Sparkles } from 'lucide-react'

// Explains why Generate is disabled and opens the settings at the fix.
export function DiscoverSetupCallout({
  readiness,
  destination,
  onOpenSettings,
}: Readonly<{
  readiness: 'setup' | 'consent'
  destination: string
  onOpenSettings: () => void
}>) {
  const consent = readiness === 'consent'
  return (
    <section
      className="discover-setup-callout"
      data-kind={readiness}
      aria-labelledby="discover-setup-title"
    >
      <span className="discover-setup-icon" aria-hidden="true">
        {consent ? (
          <ShieldCheck size={18} strokeWidth={1.75} />
        ) : (
          <Sparkles size={18} strokeWidth={1.75} />
        )}
      </span>
      <div>
        <h2 id="discover-setup-title">
          {consent
            ? 'Allow metadata sharing to start Discover'
            : 'Connect an AI provider to start Discover'}
        </h2>
        <p>
          {consent
            ? `${destination} is configured, but Discover sends nothing until you tick “I allow Discover to send this metadata” and save. Consent is asked again whenever the provider or endpoint changes.`
            : 'Add an API key and model in Recommendation settings, then allow metadata sharing. Discogs must also be configured in Settings → Integrations.'}
        </p>
      </div>
      <button
        className="button button-primary"
        type="button"
        onClick={onOpenSettings}
      >
        {consent ? 'Review and allow sharing' : 'Set up provider'}
      </button>
    </section>
  )
}
