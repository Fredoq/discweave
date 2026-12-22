-- One-time baseline upgrade of an existing DiscWeave SQLite archive: an import row keeps its own
-- title while it is linked to an existing track.
-- Apply once, with DiscWeave closed, after copying the data directory. From the repository root:
--   sqlite3 -bail "$HOME/Library/Application Support/DiscWeave/discweave.sqlite" < api/docs/backup/upgrade-import-title-before-link.sql
-- It does not depend on upgrade-untitled-tracks.sql: either script may run first.
-- A second run stops at the first ALTER TABLE and changes nothing.
BEGIN;

ALTER TABLE release_import_draft_tracks ADD COLUMN title_before_link TEXT NULL;
ALTER TABLE release_import_draft_tracks ADD COLUMN had_no_title_before_link INTEGER NOT NULL DEFAULT 0;

COMMIT;
