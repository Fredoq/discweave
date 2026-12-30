---
type: Domain Entity
title: Label
description: A label, imprint, publisher, or cataloging entity connected to releases and versions.
tags: [domain, entity, label]
timestamp: 2026-12-30T00:00:00Z
---

# Label

A Label represents a label, imprint, publisher, or other cataloging entity tied
to releases and versions.

Labels are important for collection navigation because catalog numbers, imprints,
editions, and release histories often define what a collector owns.

## Modeling Notes

- Preserve label names and catalog numbers as collector-facing metadata.
- Do not require external service identifiers for label identity.
- Support multiple labels on a release when needed.

## Collection Overview

- The Labels workspace shows releases already recorded in the active collection,
  not an external label's complete discography or a completion percentage.
- A release appears once per label, retaining all catalog numbers for that label.
  A co-label's catalog numbers are not displayed or searched under another label.
- In collection includes releases with an Owned or Needs digitization item.
  Wanted includes releases with a Wanted item. These filters can overlap when
  different copies or formats of one release have different statuses.
- Filter counts are release counts, not copy counts. Sold, unclassified, and
  metadata-only releases remain visible in All without implying ownership.
- Release search covers title, artist, year, and label-specific catalog numbers.
  Switching labels resets the release search and collection-status filter.
- The overview is read-only. Label editing and release links remain available.
  Individual collection items, their media, and statuses are accessible through
  each release's Collection item backlinks; Labels does not repeat that list.

## Followed Labels

- A collector can follow the labels they pay most attention to. Followed labels
  carry a star and always come first in the Labels list, in a Following group.
  The chosen sort order and search apply inside each group.
- A label is followed or unfollowed from its row in the list or from its page.
  Doing so never changes which label is open.
- Following is a personal mark. It does not affect releases, imports, Discover,
  or the Discogs catalog.
- Followed labels are a local, collection-scoped setting stored separately from
  the SQLite archive, so they need no database upgrade. Unlike the Discogs
  preferences, they are part of the JSON export and are restored from it.

## Optional Discogs Catalog

- A collector explicitly selects a Discogs label. Names alone do not establish
  identity, and similarly named labels are not automatically linked.
- The external catalog is loaded in pages on request, not scanned in the
  background. Loaded counts and partial coverage stay visible. Search and
  prefix filters apply only to loaded entries. Discogs can repeat the same
  edition in its label response: distinguish raw entries loaded from displayed
  unique edition/catalog-number pairs. Do not treat provider totals as a count
  of distinct albums.
- Discogs cannot filter a label by catalog number or match status. When the
  prefixes or the match status leave no loaded row to show, the next pages are
  requested one by one until a row appears or the catalog ends. Load more does
  the same until a new row appears. One search stops after ten pages, because
  Discogs limits requests per minute, and also on Cancel or a failure. Typing in
  the search field never requests pages.
- Multiple catalog-number prefixes can be selected and remembered per local
  label. These are personal filters, not claims about official Discogs Series.
  Unselected prefixes remain available rather than being deleted or classified
  as invalid data.
- The match status filter works on top of the selected prefixes and search, and
  its counts follow them. Needs review combines unmatched entries, possible
  matches, and releases found under another number. The choice lasts for the app session, per label.
- Preserve the provider's catalog-number spelling. Case and separator-insensitive
  comparison assists search and candidate matching; it does not establish release
  identity. Keep suffixes and format markers. Do not infer releases from gaps in
  a numerical sequence or collapse records with absent catalog numbers.
- An exact Discogs release ID identifies a recorded edition. A catalog number
  match has the same number on this label and a similar title or artist, but no
  recorded Discogs identity.
- A Various Artists release is compared by title only, whatever artist Discogs
  credits, because Discogs often names the artists of a split. With an unrelated
  number it is offered only when Discogs credits Various.
- The same number on this label with neither a similar title nor a similar artist
  is a possible match. The collector can confirm it, and undo that. The release
  does not change, so the answer is a local, collection-scoped setting stored
  separately from the SQLite archive. It is not part of the JSON export.
- A different number is a possible match when it shares the base: the prefix and the first
  number after it. `50WEAPONS#008` and `50WEAPONS008DGTL` share a base. It also
  needs a similar title or artist, because a suffix can mean another release:
  `50WEAPONS03CD` is an album and `50WEAPONS#003` a single. The collector says
  that it is the same release, which adds the Discogs number, or adds a separate
  release.
- The prefix of a base is the longest one selected for the label that a digit
  follows, otherwise the leading brand. A number with more digits after the
  first run is compared only as a whole. Changed prefixes affect matching the
  next time the catalog is loaded.
- Titles are similar when at least half of the words of the shorter one are in
  the other, ignoring words such as EP or Remixes. Artists are similar when one
  name contains the other, such as `Garnier*` and Laurent Garnier.
- A split credited by Discogs as one line, such as "A / B", has the same artist
  when it names all the artists recorded on the release.
- A release on this label with the same artist and title under another number, or
  without a recorded number, is shown as the same release under another number.
  The collector can add the Discogs number to it and undo that, or add a separate
  release. Nothing is added automatically: a single and an album can share a
  title. A release explicitly marked as having no catalog number is not offered.
- An added number goes after the recorded ones, because the first number is used
  to name files. Adding a number does not link the release to that Discogs
  edition: the recorded copy can be a different format.
- Unmatched means not matched, not missing from the collection. Owned and Wanted
  are independent statuses derived from recorded collection items, not from metadata alone.
- Different editions are not automatically merged. Catalog browsing does not
  write releases, change files, or synchronize a Discogs account's wantlist.
  Add release opens the release as an editable import draft that goes to Wanted
  or straight to the collection, with a medium and final confirmation. The draft links back to the label catalog. See
  [Import Deduplication](../workflows/import-deduplication.md).
- Label choice and prefix preferences are local, collection-scoped settings
  stored separately from the SQLite archive. They do not require a database
  upgrade and are not part of the portable catalog export. No credentials are
  stored in these preferences.

## Import Label Matching

- When an import carries a Discogs label ID, confirmation first reuses the
  collection label explicitly linked to that Discogs label, even if the local
  label was renamed (for example, `PC Music (3)` renamed to `PC Music`).
- Without a linked label, confirmation falls back to the exact normalized name,
  then creates a new label. A label created from a Discogs import is linked to
  that Discogs label so later imports find it after a rename.
- An existing label found by name is not linked automatically: a matching name
  does not establish Discogs identity.

## Workspace Layout and Explicit Choices

- Labels use a compact, independently scrolling index rail and a wide workspace.
  The catalog is not constrained to the generic sticky detail sidebar.
- Collection and Discogs catalog remain separate views of the selected label.
- Discogs label choice uses a modal with radio rows, provider IDs, and external
  links. Only **Use selected label** persists a choice; Cancel and Escape discard
  the unsaved selection. Failed saves retain the selection for retry.
- Prefix editing is a local draft in a popover. **Apply filters** persists the
  complete selection once; Cancel, Escape, or leaving the popover discards it.
  Existing applied chips can be removed individually.
- Provider requests are cancelled or ignored on dismissal or navigation.
  Search results must belong to the submitted query, and a failed new search
  must not make previous results selectable under the new query.

## Related Knowledge

- [Release](release.md)
- [Import Deduplication](../workflows/import-deduplication.md)
