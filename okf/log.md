# OKF Maintenance Log

## 2027-01-02

- A folder import can take tracks that the folder lacks from the collection,
  together with their files, and files can fill the gaps of a release that is
  already in the collection. Files added to a Wanted release also bring in the
  files its other tracks have. See
  [Import Deduplication](workflows/import-deduplication.md).

## 2027-01-01

- Deleting a release also removes its ratings and those of the tracks it takes
  with it. A rated track can be deleted unless it is on several releases. See
  [Destructive Operations](workflows/destructive-operations.md).

## 2026-12-30

- Releases opened with Add release share one import, a release already waiting is
  opened again instead of added twice, and a finished external import is
  archived by itself. See [Import Deduplication](workflows/import-deduplication.md).
- A release with the same number on the same label is always at least a possible
  match, and the collector can confirm it. See [Label](domain/label.md).
- A filtered Discogs catalog loads further pages by itself until it has a row to
  show. See [Label](domain/label.md).
- A label's Discogs catalog suggests possible matches: releases whose number has
  the same prefix and number but another suffix, with a similar title or artist.
  See [Label](domain/label.md).

## 2026-12-29

- Splits match in a label's Discogs catalog when the release is recorded as
  Various Artists or with separate artists, and the catalog can be filtered by
  match status. See [Label](domain/label.md).

## 2026-12-28

- Labels can be followed: they get a star and come first in the Labels list. See
  [Label](domain/label.md).
- Add release accepts Discogs tracklists without numbers and with grouped
  tracks, and says why a release could not be opened. See
  [Import Deduplication](workflows/import-deduplication.md).

## 2026-12-27

- Importing files offers the matching Wanted release and changes its digital copy
  to Owned. See [Import Deduplication](workflows/import-deduplication.md).
- Add release, from Labels and Discover, opens an editable import draft instead
  of a separate review screen. It goes to Wanted or straight to the collection.
  The collector's edits win over Discogs, and tracks are matched against the
  collection as in a folder import. See
  [Import Deduplication](workflows/import-deduplication.md).
- Tracks marked as having no title are never duplicate candidates. See
  [Review Workbench](workflows/review-workbench.md).

## 2026-12-26

- Differing ratings no longer block a track merge: the user chooses the rating to
  keep in the merge preview. See
  [Review Workbench](workflows/review-workbench.md).
- Review Workbench can move a version together with its own stack into the stack
  of the original, and Dismiss is the only manual way to close an issue. See
  [Review Workbench](workflows/review-workbench.md).
- Review Workbench covers the collection only: import notices left the queue, and
  unmapped files moved to Missing metadata. See
  [Review Workbench](workflows/review-workbench.md).
- A track merge preview reads only the import drafts that reference a selected
  duplicate, so it no longer fails on collections with many imported covers. See
  [Review Workbench](workflows/review-workbench.md).
- Review Workbench offers a stack for remixes and versions instead of listing
  them as duplicates, and the duplicate comparison can move a different version
  into a stack. See [Review Workbench](workflows/review-workbench.md).

## 2026-12-23

- An import row named as a remix also finds the track that keeps the remixer only
  in its credits. See
  [Import Deduplication](workflows/import-deduplication.md).
- Import matching ignores spelling differences of version words, such as `Rmx`
  and `Remix`. See
  [Import Deduplication](workflows/import-deduplication.md).

## 2026-12-22

- Import rows are matched with existing tracks by title and main artist, with
  exact matches first and no matches without a shared main artist; review
  offers one choice per row with full match details. See
  [Import Deduplication](workflows/import-deduplication.md).
- Tracks and release-only rows can be marked as having no title while the
  written title keeps driving files, tags, and exports. Existing databases need
  the one-time script `api/docs/backup/upgrade-untitled-tracks.sql`. See
  [Track](domain/track.md).
- A linked import row keeps its own title in the saved draft. Existing databases
  need the one-time script
  `api/docs/backup/upgrade-import-title-before-link.sql`.

## 2026-12-19

- Discogs release lookup sorts candidates by release date, oldest first, with
  year-only dates after full dates, and offers title, artist, catalog number,
  and Discogs match orders. See
  [Import Deduplication](workflows/import-deduplication.md).

## 2026-12-18

- Imports lists import sessions and watched folders as one folder list, folds
  folders with nothing to review, and no longer opens a finished release when a
  folder is selected. See
  [Watched Import Folders](workflows/watched-import-folders.md).

## 2026-12-13

- Import rows linked to an existing track start from that track's saved
  ratings, and confirm writes only ratings set in the draft. See
  [Local-First Desktop](product/local-first-desktop.md).

## 2026-12-12

- The API writes a daily SQLite backup and one before JSON restore and import
  session, artist, and release deletes, with bounded retention; a failed
  pre-operation backup refuses the operation. See
  [SQLite Storage](architecture/sqlite-storage.md) and
  [Destructive Operations](workflows/destructive-operations.md).
- The packaged desktop app shows a dismissible banner when a newer GitHub
  Release exists, linking to its release page without auto-updating. See
  [Local-First Desktop](product/local-first-desktop.md).

## 2026-12-06

- Import confirmation matches labels by their Discogs label link before the
  name, and links labels it creates from Discogs. See [Label](domain/label.md).
- Import confirmation applies default file names and tags unless switched off,
  saves ratings set during import, and stays on Imports unless opening the
  release is turned on. See [Local-First Desktop](product/local-first-desktop.md).
- The default file plan keeps tags the import does not model and stops when a
  file's tags cannot be read; only ratings that fail to save stay pending.

## 2026-12-05

- Recorded Discover readiness guidance, cause-specific errors, staged
  generation progress, and the 8,000-token output budget for reasoning models.
  See [Discover](product/discover.md).

## 2026-11-14

- Defined local primary-cover selection in import review, app-owned image
  copies, explicit no-cover state, and preservation of existing catalog covers.
  Added explicit MusicBrainz edition lookup and Cover Art Archive front-cover
  selection, retaining source provenance without borrowing another edition.
  Candidate storage uses the existing import-artifact area without changing the
  SQLite schema. See [Release](domain/release.md) and
  [Import Deduplication](workflows/import-deduplication.md).

## 2026-11-12

- Hardened copy persistence and asynchronous editor transitions: explicit
  ownership, dictionary media profiles, same-type physical-detail preservation,
  server-assigned selection, and stale completion guards. See
  [Owned Item](domain/owned-item.md).

## 2026-11-11

- Moved specialized inventory and relation managers into collapsed Tools while
  keeping their routes, global filters, reassignment, and legacy records
  accessible. See [DiscWeave](product/discweave.md).

- Added contextual copy management to Release and explicit relationship
  management to Artist and Track details while retaining legacy workspaces.
  Aligned relation editing with supported persisted fields and preserved artist
  relationship periods. See [Owned Item](domain/owned-item.md),
  [Artist](domain/artist.md), and [Track](domain/track.md).

- Aligned Search toolbar actions with the saved-view selector and kept their
  controls together when the toolbar wraps on narrower windows.

- Reframed Catalog as Search while preserving its route and saved views, and
  grouped navigation without removing inventory or relationship editors.
  See [DiscWeave](product/discweave.md).

- Defined opt-in Discogs label browsing, personal catalog-prefix filters,
  explicit partial coverage, conservative collection matching, and reuse of
  Wanted import review. See [Label](domain/label.md).

## 2026-11-10

- Removed the duplicate collection-item list from label details. Individual
  copies remain accessible through their release. See [Label](domain/label.md).

- Defined the label collection overview, label-specific catalog search, and
  overlapping In collection / Wanted release filters. See [Label](domain/label.md).

## 2026-11-07

- Separated Review Workbench attention signals from optional completeness,
  tightened detection confidence, and defined global counts and full-queue
  pagination. See [Review Workbench](workflows/review-workbench.md).

## 2026-11-02

- Scoped optional metadata-only release recommendations, secure desktop BYOK,
  catalog verification and explicit Wanted review. See [Discover](product/discover.md).

## 2026-10-14

- Discogs release search matches the descriptive fields together or the
  catalog number and barcode, and the track count applies to both. See
  [Import Deduplication](workflows/import-deduplication.md).

## 2026-10-13

- Import review can play a draft track's scanned file in the default player
  and move an unconfirmed draft's release folder or files to the system Trash
  after a confirmation that shows exactly what moves. The draft is then
  skipped. See [Destructive Operations](workflows/destructive-operations.md).

## 2026-10-11

- Replaced ten-point ratings with a five-point scale and a standout mark on
  top of a 5, shown as a level meter. Added computed track averages for
  releases, labels, and artists, with per-criterion artist roles and
  alias/group transitivity.
- The rating change adds `rating_values.is_standout` and
  `rating_criteria.artist_average_roles`. The product still has no runtime
  schema upgrader: an existing archive is upgraded once with the reviewed
  script `api/docs/backup/upgrade-ratings-to-five-point.sql`, which also
  converts stored ten-point ratings.

## 2026-10-10

- Added watched import folders: a watched folder appends new releases to its
  import, and disk changes to known releases are flagged and applied only on
  request. Watching belongs to the folder and outlives its import session;
  every catalog release stored under the folder is compared with disk. Watch
  state lives in desktop settings, not in the collection database.

## 2026-10-04

- Added staged local edits during import: file renames and tags prepared on
  an import draft are applied after confirmation, then the Releases tab opens
  with the new release selected.

## 2026-10-03

- Added Disc folder import patterns so a release folder with nested disc or
  part subfolders, including titled ones, imports as one release. Album tags
  that differ only by a disc suffix no longer split the release into Loose
  files, and review orders draft tracks by disc.

## 2026-08-21

- Accepted the local-file Discogs enrichment workflow: match rows independently
  of source order, preserve local-file identity while applying Discogs
  metadata/order, review ambiguous matches, and block incomplete Tracklist
  mappings without blocking other selected groups; metadata-only drafts retain
  authoritative server-side row binding.

## 2026-08-14

- Documented the free macOS distribution path: final DMGs use a complete ad-hoc
  signature and require a one-time Privacy & Security override, while optional
  Developer ID credentials enable signed and notarized releases.
- Required strict verification of the application inside the final DMG before
  either release mode can be published.

## 2026-06-27

- Created the initial DiscWeave OKF bundle.
- Captured product, domain, architecture, workflow, and roadmap knowledge that
  future agents should inspect before related implementation work.
- Replaced the repo-local DiscWeave OKF skill with the reusable global `$okf`
  skill.
- Captured the accepted Track metadata, relation-derived stack, and release-only
  tracklist row direction in the domain and import workflow pages.

## 2026-06-28

- Clarified that linked release tracklist rows can edit canonical Track
  metadata, while row position, disc, and side remain release metadata.
- Clarified that import confirmation applies reviewed Track metadata to linked
  existing Tracks.
- Captured product-owned Track stack relation semantics: `remixOf` and
  `versionOf` are protected first-class stack relation codes, while edit-like
  variants are modeled as `versionOf`.

## 2026-07-17

- Captured the collection-scoped searchable Track stack assignment workflow,
  including source and destination eligibility, explicit relation meaning, and
  shared validation with drag-and-drop.
- Captured Release-scoped Track quick-open behavior and its boundary between
  trusted operating-system file opening and in-app playback.
- Captured persistent post-edit local file trust, including identity
  verification across desktop restarts and the requirement to rescan files
  changed outside DiscWeave.
- Clarified that full-scan file provenance survives metadata parsing failures
  when the path, size, timestamp, and SHA-256 hash were captured successfully.

## 2026-07-24

- Captured deterministic, explainable, collection-scoped local original-track
  discovery as a read-only workflow.
- Clarified that confirmed original discovery may atomically promote an
  eligible standalone target while creating its directed stack relation, while
  stacks remain relation-derived views.

## 2026-08-02

- Captured the external original-track workflow: MusicBrainz Recording lineage
  and Track MBID survive persisted review, while Discogs release provenance is
  optional enrichment after authoritative route matching.
- Captured collection-scoped zero/one/many provenance resolution, independent
  persisted Release and Track selections, optimistic review revisions, and
  typed provider rebind as the only route/row replacement path.
- Captured metadata-only external confirmation, explicit Wanted medium intent,
  Required relation atomicity, and the rule that external metadata creates no
  local file artifacts or implicit ownership.
- Approved a pre-release baseline exception: while no user-owned archives
  exist, the local development database may receive a one-time reviewed
  baseline upgrade or be reset/recreated from the current EF model without
  adding migrations or a runtime upgrader. This exception expires before the
  first release that must preserve user archives.
- Clarified original-track review UX: low-confidence diagnostics remain
  visibly distinct, but a user may explicitly acknowledge the weak evidence to
  open and confirm a manual review. Partial MusicBrainz results explain their
  incompleteness and are presented as leads rather than confirmation.
- Clarified MusicBrainz search transparency: a zero-result version-title query
  retries with the catalog base title, and the review exposes safe request URLs
  plus mapped response summaries. Search matches without explicit lineage
  remain diagnostics unless the deterministic multi-factor structural rule is
  met.

## 2026-08-08

- Simplified original-track candidate review: selecting a Low-confidence lead
  now opens Review without a second acknowledgement checkbox, while the final
  mutation retains its explicit warning and confirmation. Selected external
  cards show the earliest release route instead of inference and evidence
  diagnostics.
- Replaced the external evidence-inspector step with a compact release picker.
  Discovery diagnostics stay out of the product UI, release provenance and
  positions remain visible, and the import-draft action no longer disappears
  while a release choice is required.
- Added bounded deterministic MusicBrainz original discovery across Recording
  relations, Work performances, source-release siblings, and release-group
  fallback search. Candidate roles, named evidence, request paths, mapped
  counts, and incomplete-lane warnings are preserved through API review.
- Required a concrete release route before Work-performance results can stop
  release-group fallback, and removed external-only routeless Recordings from
  the selectable candidate list while preserving exact local Track matches.
- Documented that complete multi-factor structural evidence may produce a
  reliable inferred historical root, while Shared Work or chronology alone
  remains diagnostic. No LLM, embedding, vector database, or MusicBrainz token
  is required.
