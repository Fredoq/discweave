# Migration Policy

DiscWeave treats collection data as durable product data. The local desktop baseline currently creates the SQLite schema from the EF Core model. Future schema upgrade work must preserve the ability to upgrade an existing archive without rewriting history.

## Pre-release baseline exception

Before the first release with user-owned archives, the project owner may apply a
one-time baseline upgrade to the local development database (or export/reset
and recreate it) using a reviewed operational script. This exception does not
add EF Core migrations or a runtime schema upgrader to the product. It is valid
only while the product is an internal, disposable pre-release and no user-owned
archive must be preserved.

Once real user archives exist, this exception expires and schema-affecting
changes require an approved backup/export-and-restore procedure or an
append-only upgrade path before release.

## Existing SQLite baseline reset

`EnsureCreated` creates a missing SQLite schema; it does not add columns to an
existing database. During the pre-release baseline exception only, a
project-owner-approved schema change such as
`release_import_draft_tracks.has_explicit_version_year` may therefore use this
reset procedure. This documentation change neither authorizes nor performs a
reset. When the project owner approves one, follow the
[pre-release SQLite schema reset](../backup/local-backup-restore.md#pre-release-sqlite-schema-reset).
Do not use it after user-owned archives exist.

## Five-point rating baseline upgrade

The five-point rating change adds `rating_values.is_standout` and
`rating_criteria.artist_average_roles` and rescales stored ratings. Under the
baseline exception above, an existing local database is upgraded once with the
reviewed script
[`upgrade-ratings-to-five-point.sql`](../backup/upgrade-ratings-to-five-point.sql):
quit DiscWeave, copy the data directory, then run this from the repository
root (adjust the database path when `DISCWEAVE_DATA_DIR` is set):

```sh
sqlite3 -bail "$HOME/Library/Application Support/DiscWeave/discweave.sqlite" < api/docs/backup/upgrade-ratings-to-five-point.sql
```

The script maps 1-5 to 1, 6-9 to 2-5, and 10 to a standout 5, keeps every other
table untouched, and refuses to run twice. JSON restore applies the same
mapping to snapshots older than `formatVersion: 3`.

## Untitled track baseline upgrade

The "No title" marker adds a `has_no_title` column to `tracks`,
`release_tracks`, and `release_import_draft_tracks`. Under the baseline
exception the application has no upgrade path for it. An import row also keeps
its own title while it is linked, in `title_before_link` and
`had_no_title_before_link` of `release_import_draft_tracks`. An existing
database is upgraded once with
[`upgrade-untitled-tracks.sql`](../backup/upgrade-untitled-tracks.sql) and
[`upgrade-import-title-before-link.sql`](../backup/upgrade-import-title-before-link.sql):
quit DiscWeave, copy the whole data directory, then from the repository root run
both commands

```sh
sqlite3 -bail "$HOME/Library/Application Support/DiscWeave/discweave.sqlite" < api/docs/backup/upgrade-untitled-tracks.sql
sqlite3 -bail "$HOME/Library/Application Support/DiscWeave/discweave.sqlite" < api/docs/backup/upgrade-import-title-before-link.sql
```

The first script also marks existing `Untitled` titles by the same rule as the
application. Both write only new columns, so titles, files, ratings, and
relations stay as they are. The scripts are independent. A script that was
already applied stops with `duplicate column name` and changes nothing, so the
other one can still be run.

## Rules

- Do not reintroduce generated EF Core migrations unless a future task explicitly scopes a durable upgrade path.
- If migrations are reintroduced, keep them append-only, readable, and reviewable.
- Rewrite a baseline schema only with explicit project-owner approval for a deliberate schema reset.
- Back up collection data before applying migrations that affect catalog, ownership, import, search, export, settings, playlists, ratings, or authentication data.
- Back up local desktop databases and collection exports before shipping schema-affecting ownership changes such as adding `OwnedItemDetails.Note` / `owned_items.note`.
- Prefer reversible operational procedures for risky changes: export JSON first, apply migration, verify acceptance checks, then keep the backup until the upgraded archive is confirmed.

## Rollback Expectations

Rollback is an operational decision, not an automatic promise. If a schema upgrade cannot safely roll back automatically, document the recovery path in the same change, usually by restoring from a JSON export or database backup.
