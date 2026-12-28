---
type: Product Feature
title: Discover
description: Optional metadata-only recommendations for verified releases outside the collector's catalog.
tags: [product, recommendations, privacy, imports]
timestamp: 2026-12-05T00:00:00Z
---

# Discover

Discover suggests up to ten concrete releases outside the current collection.
The default action uses the collection's rated music without requiring a seed.
A repeat request seeks new candidates rather than merely shuffling the old list.
Remixes and different recordings are not automatically collapsed into originals.

## Evidence and Eligibility

- Only the built-in Overall criterion and its standout flag define automatic
  taste input. Unrated entries are not dislikes; arbitrary criteria are not
  silently blended.
- Positive and negative examples remain distinct. A bounded profile preserves
  multiple tastes rather than claiming every rated item was transmitted.
- The AI provider supplies untrusted release leads. The API resolves them against the
  catalog provider and verifies artist/title identity before display.
- Collection entries, including Owned and Wanted items, are excluded. Reliable
  master identity suppresses alternate editions; incomplete identity cannot
  support a guarantee that every unknown edition is recognized.
- Local history and distinct Not interested / Already know feedback suppress
  repeat suggestions. Already know does not mean a negative taste rating.
- Results can contain fewer than ten releases. Provider failure must not erase
  the previous visible batch. Reasons refer to metadata, never audio analysis.

## Privacy and Runtime

AI is optional and uses the collector's own provider account. Explicit consent
is required, per provider, before sending up to 40 rated artist/title/Overall/standout examples,
up to 20 recent artist/title exclusion hints, and optional selected-item context. Audio,
local file paths, notes, Discogs account payloads and credentials are not prompt
inputs. There are no live paid API calls in the automated test suite.

## AI Providers

Every provider is reached through the OpenAI-compatible Chat Completions
protocol with a strict JSON schema, the de facto interface shared by hosted
and local model servers. This avoids a provider-specific SDK and keeps one
bounded request path for Discover and playlist suggestions.

- **OpenAI** uses `https://api.openai.com/v1` with `store: false`.
- **OpenRouter** uses `https://openrouter.ai/api/v1` with
  `provider.require_parameters` and `provider.data_collection: deny`, so
  requests reach only endpoints that honour the schema and do not collect
  prompts. Model ids are `author/slug`.
- **Custom** accepts any OpenAI-compatible base URL. It must be HTTPS, or plain
  HTTP on loopback for local servers; credentials, query strings and fragments
  are rejected. The API key is optional. A saved key is never reused after the
  endpoint URL changes.

Each provider keeps its own key, model and consent; saving one makes it active
for Discover and playlist suggestions. Version 1 OpenAI-only credentials migrate
to the OpenAI profile. Connection tests never generate: OpenAI reads the model,
OpenRouter reads the key and the model's structured-output endpoints (two
requests), and Custom lists the endpoint's models.

## Credentials and Limits

Electron owns the key and provider request. OS-backed encrypted storage is used
when available; otherwise the UI reports session-only storage. The key is never
returned to the renderer, exported with the catalog, or stored in plaintext
settings. Browser mode does not pretend to provide desktop secret storage.

Requests are bounded and cancellable. The six-request hourly session limit is
shared by generation and connection tests. It counts attempted AI provider HTTP
requests, including failed or subsequently cancelled attempts; local validation,
catalog preflight and profile failures before that boundary do not consume it.
Each request allows up to 8,000 output tokens. Reasoning ("thinking") models
count their hidden reasoning against that budget, so a smaller cap could be
spent entirely on thinking and return no answer; providers bill actual usage.
A reply cut off at the limit is reported as such, naming reasoning when the
provider's usage shows it. Provider output cannot choose URLs,
credentials, tools, local API routes, or catalog mutations. OpenAI requests use
`store: false`; this does not promise zero provider retention or eliminate abuse
monitoring. Consult the provider's current data controls and billing terms.

## Readiness, Errors and Progress

Generate stays disabled until the active provider is configured and its
metadata-sharing consent is saved. Discover then explains which step is missing
and can open Recommendation settings with the consent checkbox highlighted and
focused; the settings badge distinguishes Not configured, Consent required and
Connection ready. Errors shown to the collector name the cause (missing
consent, Discogs not connected, hourly limit, timeout, rejected key, output
limit) using only messages authored by the desktop modules, never provider or
transport bodies.

While generating, Electron reports four stages to the requesting window:
Discogs check, ratings profile, AI request and Discogs verification. Progress
events carry counts only (examples sent, leads received), never metadata. The
page shows these stages with an elapsed timer and skeleton results; results
arrive in one verified batch rather than streaming, because every lead must be
catalog-verified before display.

## Review and Listening

A recommendation is read-only. Add release opens a persisted, editable import
draft that goes to Wanted or straight to the collection, and requires a medium
and confirmation. It creates no fake local
audio. See [Import Deduplication](../workflows/import-deduplication.md).

Discogs links identify verified provider releases. Apple Music is a clearly
labelled search fallback, not an asserted canonical match or a promise that the
release is available. Discover does not require Apple Developer credentials or
access to the user's music library.

## Related Knowledge

- [Product Boundaries](product-boundaries.md)
- [API Sidecar](../architecture/api-sidecar.md)
- [Collection Isolation](../architecture/collection-isolation.md)
- [Import Deduplication](../workflows/import-deduplication.md)
