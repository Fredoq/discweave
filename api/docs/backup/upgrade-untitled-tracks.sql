-- One-time baseline upgrade of an existing DiscWeave SQLite archive to the "No title" marker.
-- Apply once, with DiscWeave closed, after copying the data directory. From the repository root:
--   sqlite3 -bail "$HOME/Library/Application Support/DiscWeave/discweave.sqlite" < api/docs/backup/upgrade-untitled-tracks.sql
-- A second run stops at the first ALTER TABLE and changes nothing.
-- Only the new marker columns are written: titles, files, tags, ratings, and relations stay as they are.
BEGIN;

ALTER TABLE tracks ADD COLUMN has_no_title INTEGER NOT NULL DEFAULT 0;
ALTER TABLE release_tracks ADD COLUMN has_no_title INTEGER NOT NULL DEFAULT 0;
ALTER TABLE release_import_draft_tracks ADD COLUMN has_no_title INTEGER NOT NULL DEFAULT 0;

-- Placeholder titles: "Untitled" or "[untitled]", alone or followed only by bracketed text such as
-- "(Siriusmo Remix)". "Untitled 1" and "Untitled Love" are real titles and stay unmarked.
CREATE TEMP TABLE untitled_titles AS
WITH titles(title) AS (
    SELECT title FROM tracks
    UNION SELECT title_override FROM release_tracks WHERE track_id IS NULL AND title_override IS NOT NULL
    UNION SELECT title FROM release_import_draft_tracks
),
suffixes(title, suffix) AS (
    SELECT title, trim(CASE
        WHEN lower(trim(title)) LIKE '[untitled]%' THEN substr(trim(title), 11)
        ELSE substr(trim(title), 9)
    END)
    FROM titles
    WHERE lower(trim(title)) LIKE 'untitled%' OR lower(trim(title)) LIKE '[untitled]%'
)
SELECT title
FROM suffixes
WHERE suffix = ''
    OR (
        substr(suffix, 1, 1) IN ('(', '[')
        AND substr(suffix, -1) IN (')', ']')
        -- After joining neighbouring groups, no closing bracket may be left inside the text.
        AND rtrim(replace(replace(replace(replace(replace(replace(replace(replace(suffix,
            ') (', ' '), ') [', ' '), '] (', ' '), '] [', ' '),
            ')(', ' '), ')[', ' '), '](', ' '), '][', ' '), ')]') NOT GLOB '*[])]*'
    );

UPDATE tracks SET has_no_title = 1 WHERE title IN (SELECT title FROM untitled_titles);
UPDATE release_tracks SET has_no_title = 1
WHERE track_id IS NULL AND title_override IN (SELECT title FROM untitled_titles);
UPDATE release_import_draft_tracks SET has_no_title = 1 WHERE title IN (SELECT title FROM untitled_titles);

DROP TABLE untitled_titles;

COMMIT;
