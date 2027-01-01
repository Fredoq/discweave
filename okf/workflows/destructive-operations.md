---
type: Workflow
title: Destructive Operations
description: User data is important and destructive operations require explicit confirmation.
tags: [workflow, data-safety, destructive-actions]
timestamp: 2026-12-12T00:00:00Z
---

# Destructive Operations

Treat all DiscWeave user data as important.

Any destructive operation must require explicit confirmation and should make the
scope of deletion or mutation clear to the user.

## Expectations

- Avoid implicit destructive side effects.
- Make the affected collection, entity, and relationship scope clear.
- Write tests for destructive workflows that affect domain data, imports,
  exports, or collection isolation.

## Release and Track Deletion

Deleting a release also removes its credits, owned copies, and ratings, plus the
tracks no other release or track relation uses, with their credits and ratings.
Ratings of shared tracks stay.

Deleting a track also removes its credits, ratings, and place in the tracklist.
A track on more than one release, or with a track relation, cannot be deleted.

If another record, such as a playlist or an import draft, still uses the release
or track, the delete is refused with the reason and nothing changes.

## Safety Backups

JSON restore and deleting an import session, an artist, or a release first
write an automatic database backup, or reuse one made in the last 5 minutes.
A reused backup can be a scheduled one and does not contain changes made after
it. If a new backup fails, the operation is refused and nothing changes. Outside local desktop mode backups are off unless
`DiscWeave:Backups:Directory` is set, and these operations then run without a
copy. See [SQLite Storage](../architecture/sqlite-storage.md#automatic-backups)
and [local backup and restore](../../api/docs/backup/local-backup-restore.md#automatic-database-backups).

## Deleting Import Files From Disk

Import review can move an unconfirmed local-files draft's files to the system
Trash; nothing is unlinked permanently.

- The desktop shell only touches files an import scan captured, and it plans
  the move before the user confirms it in a dialog that shows the folder, the
  audio count, and the other files that go with it.
- The whole release folder goes to Trash only when it holds no audio from other
  releases and is not an import source root, a watched folder, the home folder,
  or a filesystem root. Otherwise only the draft's own audio files move.
- Confirmation is bound to a one-use desktop plan. If the affected files or
  folder contents change before execution, nothing moves and the user must
  close the dialog and confirm a fresh plan.
- Import source roots recovered from scan manifests remain protected from
  whole-folder removal after restart; this does not authorize unattended rescans.
- After a successful move the draft is marked Skipped. Confirmed drafts cannot
  be trashed from import; the catalog release must be deleted first.

Pending loose files can go to the Trash the same way, from the loose file
selection bar or from a single file.

- Selected loose files are planned per containing folder, with the same rules
  as a draft, and one desktop plan covers every folder of the selection, so
  the selection size has no folder limit. A folder goes whole only when every audio file in it is selected,
  so a partial selection keeps the folder and the dialog offers to select the
  folder's other pending loose files.
- Only the loose files that actually reached the Trash are marked
  `trashed`; a failed move leaves the rest pending.

## Related Knowledge

- [Owned Item](../domain/owned-item.md)
- [Collection Isolation](../architecture/collection-isolation.md)
- [Product Boundaries](../product/product-boundaries.md)
- [Watched Import Folders](watched-import-folders.md)
