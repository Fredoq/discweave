---
type: Architecture Decision
title: API Sidecar
description: The Electron desktop app owns a local ASP.NET Core API sidecar lifecycle.
tags: [architecture, api, electron, aspnetcore, sidecar]
timestamp: 2026-12-04T00:00:00Z
---

# API Sidecar

The DiscWeave desktop shell owns a local ASP.NET Core API sidecar lifecycle.

The API is a local companion process for the desktop app, not a public cloud
service by default.

## Constraints

- Bind local API access to loopback.
- Protect local API calls with a per-launch token.
- Local desktop requests have no aggregate application rate quota after the
  per-launch token has been validated; provider-specific request gates remain
  in effect.
- Avoid local login UI in baseline local mode.
- Keep sidecar lifecycle behavior aligned with the Electron app.
- Keep sidecar logs bounded: Electron caps `backend.log` and keeps one previous
  file, and the API does not log routine database commands.
- The sidecar owns the authoritative external metadata workflow. MusicBrainz
  supplies explicit Recording lineage plus bounded Work, release, and
  release-group evidence for deterministic original-track inference; Discogs
  is an optional release-edition enrichment provider. Provider registries
  expose canonical identities, while collection IDs, ownership, notes, paths,
  credentials, and write authorization never enter public-provider cache keys.
- MusicBrainz discovery and cover-edition search share one request gate per
  backend process. It owns each send through response headers or failure, then
  enforces at least one second of monotonic-time cooldown. Metadata requests do
  not follow automatic redirects. Separate backend instances and other network
  clients are outside this process-wide limit. Discovery also uses a cache,
  retry policy, operation timeout, and per-operation attempt budget. Partial or truncated
  lanes are surfaced as warnings and confidence caps, not hidden or promoted
  to authoritative lineage. No LLM credentials or semantic-search service is
  required.
- Discovery has two explicit read-only modes. The initial release-first mode
  follows bounded Recording and release-group routes to concrete editions and
  does not load Work performances. A user-triggered deep mode then evaluates
  the broader Recording, Work, chronology, and release context; its results
  append to, rather than replace, the initial release routes.
- Authoritative re-fetches occur during draft creation, preflight, typed rebind,
  and confirmation. Search remains read-only and cannot authorize a catalog
  mutation.

## Optional Discover Broker

The separate Discover recommendation workflow keeps AI provider credentials
and provider requests in Electron, not the renderer or API settings. A narrow
trusted-frame bridge performs a bounded profile → untrusted leads → verified
release pipeline. The API owns collection-scoped profile snapshots, catalog
resolution, eligibility/history, and import validation; a provider response
cannot authorize a catalog write. Existing deterministic original-track
discovery does not acquire an LLM dependency. See [Discover](../product/discover.md).

## Related Knowledge

- [Local-First Desktop Direction](../product/local-first-desktop.md)
- [SQLite Storage](sqlite-storage.md)
- [Collection Isolation](collection-isolation.md)
