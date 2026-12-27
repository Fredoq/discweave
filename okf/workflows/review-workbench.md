---
type: Workflow
title: Review Workbench
description: A collection-scoped review queue that separates actionable signals from optional completeness and preserves triage decisions.
tags: [workflow, review, collection, metadata]
timestamp: 2026-12-27T00:00:00Z
---

# Review Workbench

The default UI focus is **Needs attention**. Incomplete optional metadata and
collection goals remain available under **Optional completeness**, with **All
signals** for a combined view. Focus is derived from the signal subtype, not a
new persisted issue state. Switching focus does not dismiss or resolve anything.

Optional completeness includes missing dates, labels, track durations, physical
copy condition or storage location, and file codec metadata; physical-to-digital
and lossy-to-lossless coverage; and wanted releases not yet owned. Explicit
Needs Digitization status, duplicate candidates, missing file links or formats,
unmapped files, and relation gaps remain actionable.

## Collection Only

The queue describes the collection, not how it was imported. Import warnings,
duplicate-file outcomes and skipped relations belong to Import review and never
become Review signals, not even after confirmation. A gap that an import leaves
in the catalog is found by the catalog detectors, such as a missing release date
or a version without a relation. A release with a known year is not a gap.

Import notices triaged before this rule stay stored but are not listed or
counted in any state, and refresh closes the active ones. A file in the
collection that is not linked to a release track is a Missing metadata signal.
Its stable key keeps the retired `importCleanup` category, so earlier decisions
still apply.

## Signal Confidence

- Release duplicate candidates require a matching normalized title and a real,
  nonempty catalog number on the same label, plus the same known main-artist
  identities. Matching folds case and whitespace, preserving punctuation and
  edition suffixes. A shared title alone is never a release issue. Missing or
  explicitly unknown catalog numbers and unattributed or Various Artists
  releases do not provide enough evidence for this conservative detector.
- Known release years, dates, types, and provider release identifiers must not
  contradict one another. Missing fields are not evidence of a conflict. An
  incomplete release cannot bridge incompatible editions into one candidate
  group. Shared label/catalog pairs produce one signal for the same targets.
  Candidate targets explain the matching title, artist and label/catalog
  evidence and show each release's available date and type; no automatic merge
  or catalog mutation occurs.
- Track title candidates still require the same known main-artist identity.
  A title alone, including an unattributed title, is insufficient evidence.
- Tracks marked as having no title are never duplicate candidates: the shared
  `Untitled` placeholder is not evidence. `Untitled 1` is a real title and is
  still compared.
- Owned and Needs Digitization mean present possession. Wanted and Sold copies
  do not create condition, storage, linked-file, or physical coverage tasks,
  and do not satisfy possession coverage for another copy.
- Track duplicate candidates also need the same credited remixers. A remix is a
  different recording, so it is never a duplicate of its original or of a remix
  by someone else. Two records with the same remixers remain candidates.
- Two Tracks linked directly by a configured stack relation are not duplicates
  of each other. They can still appear together when a third record is not
  linked to one of them.
- Differences in length alone prove nothing and are only shown.
- Explicitly rejected import relation suggestions are decisions, not cleanup
  tasks. Their exact directed relation is excluded from later inference when
  confirmed catalog endpoints can be resolved reliably. Ambiguous historical
  endpoints are not guessed.
- An M4A container alone does not establish lossy audio quality.

## Stack Suggestions

A remix or version outside a stack is a Relation gap, not a duplicate. There are
two kinds of evidence:

- the version in the title, such as `(Pangaea Remix)` or `(Radio Edit)`, read by
  the enabled parser rules; `(Original Mix)` and `(feat. X)` are not versions;
- a credited remixer when the title names no version. The original has the same
  title and no remixer.

The original needs at least one shared main artist, the same rule as import
matches. Without an original in the collection, or when the Track is
already a member of a stack, there is no suggestion. An existing or explicitly rejected
relation also prevents it. Several originals are listed, one per stack, and the
user chooses; a single one is preselected. For Tracks without a title it is
preselected only when it is the only one on the same release.

Create stack, or Add to stack when a stack exists, opens the records next to each
other with the relation type preselected and editable. Nothing is written until
the user confirms. An original that is a member of another stack leads to the
root of that stack. Confirmation uses the regular stack assignment and its server
validation, and marks a standalone root as original.

A remix or version that is itself the root of a stack is offered Add to stack as
well. The dialog lists every member that moves with it. After confirmation the
root loses its original marker and joins the stack of the original, its direct
members are linked to that original with their relation types unchanged, and
deeper members stay with their parents. The move is rejected without changes when
the members differ from the ones shown.

The duplicate comparison offers the same step for a record that is a different
version, such as a live take, which the detector cannot recognize. There the user
chooses the relation type.

## Duplicate Track Review and Merge

Duplicate Track issues open every candidate directly in a comparison,
independent of the loaded catalog page. The comparison includes main artists,
duration, version year, the original-recording marker, credits, genres and tags,
release appearances with positions, and linked files. A missing or inaccessible
candidate blocks selection rather than silently showing a partial group.

The user explicitly selects a keeper and individual duplicates. Other candidates
remain separate. A server preview returns the current selected records, affected
dependency counts and conflicts. The displayed records and dependency state are
bound to a signed, collection-scoped, ten-minute token. A change to the selection,
metadata, dependencies or displayed identity requires a new preview and explicit
confirmation. Previewing alone does not write catalog data or resolve the issue.
Import drafts retain their cover images, so the preview reads only drafts that
reference a selected duplicate; the size of the import history must not limit a
merge. A preview that the server refuses shows the server's reason.

Confirmation runs a dedicated merge in one serializable transaction. It relinks
existing ReleaseTrack rows without changing IDs, positions, title overrides, row
credits or file links. Playlist entries keep their positions and repeats. The
keeper retains its title, duration, version year and original marker; the
confirmation shows differences, including information absent on the keeper.
Genres, tags, external references and contributor roles are combined. Matching
external reference identities retain the newest authoritative URL and timestamp.
Ratings for the same criterion and equivalent relations collapse
deterministically while retaining an existing keeper record when present. Other
ratings and directed relations are retargeted. No audio file is opened, moved,
rewritten or deleted.

When the selected records hold different values or standout marks for the same
rating criterion, the preview lists them and the user chooses which one the
keeper will have. The keeper's own rating is preselected; an unrated keeper has
no preselection when its duplicates differ. Agreeing ratings, and a rating that
only one record has, need no choice. The server refuses a merge without a valid
choice for every differing criterion.

Self-relations, stack cycles, incompatible original markers and distinct
original stacks block the entire merge until the conflict is resolved.
Unfinished imports that could overwrite the keeper and import relations that
would collapse onto themselves also block it. Confirmed import references,
suggested and reviewed relation endpoints, external bindings and provenance
selections are retargeted. External review revisions advance; historical request
and provider fingerprints remain unchanged.

Only after all references have been saved are the selected duplicate Track rows
deleted. Failure at any stage rolls back the entire operation, including search
rebuilds. A successful response refreshes the catalog and queue. If the client
cannot verify the outcome, it requires reconciliation rather than resubmission.
Closing an unsubmitted review clears selections; closing/navigation is disabled
while the merge request is pending. This operation does not use ordinary Track
update/delete endpoints or automatically choose duplicates.

## Counts and Navigation

The list API accepts `focus=actionable|optional|all`; omitted focus retains the
legacy all-signals API behavior. State totals cover the selected focus across
all categories and states. Category totals cover the selected focus and state
across all categories and pages. The result total additionally applies the
selected category.

The UI uses 100-row pages with URL-backed offsets. Focus, category, state and
sort changes reset the offset. Back and Forward restore the URL selection.
When triage removes the last row on a page, the UI returns to the last valid
page. Superseded requests cannot restore an older page or filter.

Existing stable keys and triage history are retained for unchanged signals.
Refresh uses the existing system-resolution behavior when a signal no longer
applies, so the UI offers only Dismiss to close an issue by hand. User-dismissed or user-resolved history is not deleted. Filtering and
triage do not change catalog metadata, ownership records, audio files or database
schema. Explicitly confirmed Track merges are separate catalog mutations.

## Edition-specific date review

Live missing-date signals offer a Review date action for an accessible catalog
Release. Historical signals without
a current matching release do not offer this action. Existing stable keys and
triage decisions remain intact. Date-review rows retain Open target alongside
Review date when catalog navigation is available, including when Discogs has no
applicable full date.

Date review loads the local release and searches Discogs using editable title,
main artist and catalog-number hints, or accepts a numeric release ID or Discogs
release URL. Catalog-number and descriptive searches run independently so that
the provider's merged-branch limit cannot discard one branch before ranking.
Candidates are deduplicated by source identity, then ranked by positive matches
on catalog number, artist, label, title and year. Missing or conflicting metadata
does not remove a candidate. Catalog-number spacing and separators are normalized
for ranking only; leading zeroes and distinct edition identities are preserved.
A broader title-only search remains available when the local hints differ from
Discogs. Labels and year inform ranking rather than restricting retrieval.
Search results are limited candidates, not proof that an edition is absent.
Discogs search exposes a year, not the precision of the edition's release date.
The provider already loads edition details while enriching search results; date
review reuses that evidence without repeating successful detail requests and
shows the exact precision per edition. Confirmed full dates sort first; relevance
order is preserved within each group. All other candidates
remain visible as incomplete, unavailable, failed or not yet checked. Further
groups of ten unresolved candidates can be checked sequentially, without treating
an unchecked result as year-only. Provider failures are visible and retryable;
leaving the search step or replacing its results stops further checks and ignores
late responses. A request already forwarded by the desktop may still finish.
Date completeness is not evidence that an edition matches the collection.
Source identity, catalog-number and other edition evidence remain visible, and
no date is copied between editions. Preview still retrieves the selected exact
edition and is the only path to an explicit, protected Apply date operation.
Track count is not a hard filter in this flow: the current provider search can
truncate candidates before applying that filter (issue 108).
The user checks edition title, artists, label/catalog number, formats and date,
with a link and attribution to the actual release source. A master release is
not a valid date source. Search and preview do not write collection metadata.
Choosing Preview opens a dedicated comparison step instead of appending below
the result list. Loading, provider errors and the selected edition stay visible
at the top; Back to results restores the existing search and candidate list.
Preview errors offer an explicit retry, never an automatic apply.

An explicit Apply date confirmation uses a collection- and release-scoped,
ten-minute protected preview. Changing the target or catalog snapshot requires
a new preview. The transactional operation changes only release date and its
corresponding year, preserving title, artists, labels, tracklist, copies, covers,
external sources and files. It does not attach a source or resolve unrelated
issues. Refresh retires date notices through the normal signal lifecycle.

Provider date precision is preserved in the preview. Only a trustworthy full
date can be applied with the current persisted model. Year-only and year-month
sources remain visibly incomplete; neither an assumed month nor a first day of
the month is manufactured. A future month-only persistence model requires its
own schema/upgrade design. Closing review without applying leaves data unchanged.
