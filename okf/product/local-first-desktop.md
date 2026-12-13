---
type: Product Direction
title: Local-First Desktop Direction
description: DiscWeave v2 is a local-first macOS desktop product with an Electron app and ASP.NET Core sidecar.
tags: [product, desktop, local-first, macos]
timestamp: 2026-12-12T00:00:00Z
---

# Local-First Desktop Direction

DiscWeave v2 is a local-first macOS desktop product.

Baseline architecture:

- Electron and React app UI.
- Local ASP.NET Core API sidecar owned by the desktop app lifecycle.
- SQLite database and artifact directories under macOS Application Support.
- No local login UI.
- Local mode provisions one owner and one default collection.
- Local API binds to loopback and uses per-launch token protection.
- Apple Silicon DMG releases through GitHub Releases. The free distribution
  path uses a complete ad-hoc signature and requires a one-time macOS Privacy &
  Security override. When Developer ID credentials are configured, the same
  pipeline produces a Developer ID signed and notarized DMG instead. Both paths
  strictly verify the application inside the final DMG before publication.

External original-track discovery remains local-first: the Tracks workspace
opens a persisted Import review deep link, and the local sidecar performs
collection-scoped provenance and authoritative provider validation before any
catalog mutation. A metadata-only review does not manufacture local files; it
can create a Wanted item only after the user selects its medium.

The discovery dialog prioritizes compact concrete-release results. Broader
lineage analysis is an explicit deeper-search action, remains deterministic,
and does not require an LLM or a remote semantic-search service.

Cloud service, SaaS, sync, donations, App Store distribution, mobile, and public
accounts are deferred unless a future roadmap item explicitly scopes them.

## New Version Notice

The packaged desktop app checks the latest published GitHub Release of
`Fredoq/discweave` once per launch, from the Electron main process. When that
release has a higher SemVer than the running app, a dismissible banner above
the workspace names both versions and links to the release page, where the
user downloads the DMG. Nothing is downloaded or installed automatically.

Drafts, prereleases, malformed tags, network failures, and unpackaged
development builds show no banner. Dismissing hides the banner for that version
only, per device, in a preference file under the app's userData folder rather
than browser storage, because the renderer origin changes every launch; a later
release shows it again. The web app has no update
check.

## Local File Edits

Renaming a release folder through Edit Local Files moves its auxiliary files
(including covers and nested artwork folders) along with the audio when every
supported audio file in the folder and its subfolders is selected, even when
the release contains only one track. Partial selections, folders containing
symbolic links, and moves into a child or parent folder use individual file
moves instead, leaving unselected files in place.

## Staged Local Edits During Import

On desktop, a local-files import draft can stage file renames and tag writes
before confirmation, using the same naming profiles and tag editor as the
Releases tab. Nothing is written to disk while staging. The staged plan is kept
in desktop browser storage per draft, not in the import session, so the schema
does not change.

When no plan was saved, confirmation applies the default plan by default: the
default naming profile for paths and catalog metadata for writable tags, which
is what the editor proposes before any manual change. The plan is rebuilt at
confirm time from the current draft. The default plan only writes tags the
draft has values for, so it never clears tags the import does not model, such
as comments or custom frames; clearing those is done in the editor. If a file's
current tags cannot be read, the default plan is not applied and confirmation
reports the file. A device-level "Apply on confirm" switch
leaves files untouched instead, and a saved custom plan always wins over the
default until it is reset.

Confirmation writes the catalog first. The saved or default plan is then
applied to the new release's linked local audio files through the regular local
edit bridge, and the catalog paths are reconciled. On success the plan is
cleared. Imports stays open by default; with "Open release after confirm"
turned on for this device, the Releases tab opens with the confirmed release
selected. If applying stops
partway, the release stays in the catalog, finished files keep their changes,
there is no rollback, and the remaining work is done from the Releases tab.
Tags of import files are readable before confirmation only for files captured
by a native folder scan.

## Ratings During Import

The import draft editor rates the release in a strip above the tracklist and
each included catalog track in its tracklist row (first track criterion) and in
the track details (all track criteria), including the standout mark on a 5. Pending
ratings are kept in desktop browser storage per draft, like the staged file
plan, and are written through the regular ratings API after confirmation.
Draft tracks are matched to catalog tracks by linked local file, then by disc
and position. External metadata tracks are renumbered on confirm, so they are
matched by their order among included rows. Release-only rows and skipped
tracks are not rated, and their ratings are dropped on confirm. Only ratings
that cannot be saved stay pending; they are reported after confirmation and
can be retried or discarded from the confirmed draft.

A row linked to an existing catalog track shows that track's saved ratings
until a rating is set in the draft. Only ratings set in the draft are written,
so confirming a linked row without changes keeps the track's ratings, and a
row switched back to a new track no longer shows them.

## Local File Trust

Operating-system file opens are provenance-gated. A file is eligible when its
current identity was captured by a native full scan or produced by a
successfully validated DiscWeave local edit.

Local edit provenance persists across desktop restarts and is bound to the
stable local audio file identifier, normalized absolute path, file size,
last-modified timestamp, and SHA-256 content hash. DiscWeave verifies the
current file against that identity before opening it. Files moved, renamed,
replaced, or modified outside DiscWeave require a new native full scan.

Full-scan provenance is independent of metadata parsing. When a native full
scan can read and hash an audio file but cannot parse its tags, the manifest
still records the path, size, last-modified timestamp, and SHA-256 content hash
needed for trusted opening. The metadata failure remains retryable during later
full scans. A failed content hash creates no persistent scan provenance.

## Related Knowledge

- [API Sidecar](../architecture/api-sidecar.md)
- [SQLite Storage](../architecture/sqlite-storage.md)
- [Collection Isolation](../architecture/collection-isolation.md)
- [Product Boundaries](product-boundaries.md)
