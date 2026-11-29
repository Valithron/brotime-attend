-- Multi-activity gatherings support + human-reviewed Discord archive normalization.

CREATE TABLE IF NOT EXISTS gathering_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gathering_id INTEGER NOT NULL REFERENCES gatherings(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  activity TEXT NOT NULL COLLATE NOCASE CHECK (length(trim(activity)) > 0),
  game TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_gathering_activities_gathering
  ON gathering_activities (gathering_id, sort_order, id);

-- Label the closed Spring 2026 imported season distinctly from live 2026 (Oct+).
UPDATE seasons
SET name = '2026 (Spring)'
WHERE imported = 1 AND name = '2026';

-- 2024-12-29: Krampus at Oliver Parents' House
UPDATE gatherings
SET activity = 'Other', game = 'Krampus', location = 'Oliver Parents'' House'
WHERE id = 15 AND date = '2024-12-29';

-- 2025-04-07: Nathan's House
UPDATE gatherings
SET location = 'Nathan''s House'
WHERE id = 28 AND date = '2025-04-07';

-- 2025-05-26: Nathan's Birthday
UPDATE gatherings
SET activity = 'Other', game = 'Nathan''s Birthday'
WHERE id = 34 AND date = '2025-05-26';

-- 2025-06-02: No absences; remove misread "Time was missed" note
UPDATE gatherings
SET notes = ''
WHERE id = 35 AND date = '2025-06-02';

UPDATE discord_record_metadata
SET event_title = 'Weekly Brotime', source_note = ''
WHERE gathering_id = 35;

UPDATE discord_attendance
SET status = 'present'
WHERE gathering_id = 35;

-- 2025-07-13: Disc Golf + Board Games (Zombicide)
UPDATE gatherings
SET activity = 'Disc Golf + Board Games', game = '', location = ''
WHERE id = 41 AND date = '2025-07-13';

DELETE FROM gathering_activities WHERE gathering_id = 41;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (41, 0, 'Disc Golf', '', ''),
  (41, 1, 'Board Games', 'Zombicide', '');

-- 2025-07-27: Disc Golf at Aviary (course + location)
UPDATE gatherings
SET activity = 'Disc Golf', game = 'Aviary', location = 'Aviary'
WHERE id = 43 AND date = '2025-07-27';

-- 2025-08-10: Disc Golf (Cottonwood) + Video Games (Battlefield 6)
UPDATE gatherings
SET activity = 'Disc Golf + Video Games', game = 'Cottonwood', location = 'Cottonwood'
WHERE id = 45 AND date = '2025-08-10';

DELETE FROM gathering_activities WHERE gathering_id = 45;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (45, 0, 'Disc Golf', 'Cottonwood', 'Cottonwood'),
  (45, 1, 'Video Games', 'Battlefield 6', '');

-- 2025-08-17: Disc Golf (Falcon) + Board Games (Love Letter)
UPDATE gatherings
SET activity = 'Disc Golf + Board Games', game = 'Falcon', location = 'Falcon'
WHERE id = 46 AND date = '2025-08-17';

DELETE FROM gathering_activities WHERE gathering_id = 46;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (46, 0, 'Disc Golf', 'Falcon', 'Falcon'),
  (46, 1, 'Board Games', 'Love Letter', '');

-- 2025-08-15 -> 2025-08-24: Minecraft (Sterling absent with food poisoning; other 5 present)
UPDATE gatherings
SET date = '2025-08-24', notes = 'Aug 24, Minecraft (posted Aug 26).'
WHERE id = 47 AND date IN ('2025-08-15', '2025-08-24');

UPDATE discord_record_metadata
SET date_confidence = 'explicit', source_note = 'Confirmed Aug 24, 2025 (posted Aug 26; Sterling absent).'
WHERE gathering_id = 47;

UPDATE discord_attendance
SET status = CASE WHEN member_id = 's' THEN 'absent' ELSE 'present' END
WHERE gathering_id = 47;

-- 2025-09-01: Disc Golf (Rampart) + Board Games (Pummel Party)
UPDATE gatherings
SET activity = 'Disc Golf + Board Games', game = 'Rampart', location = 'Rampart'
WHERE id = 48 AND date = '2025-09-01';

DELETE FROM gathering_activities WHERE gathering_id = 48;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (48, 0, 'Disc Golf', 'Rampart', 'Rampart'),
  (48, 1, 'Board Games', 'Pummel Party', '');

-- 2025-09-14: Disc Golf + Board Games (Pummel Party)
UPDATE gatherings
SET activity = 'Disc Golf + Board Games', game = '', location = ''
WHERE id = 50 AND date = '2025-09-14';

DELETE FROM gathering_activities WHERE gathering_id = 50;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (50, 0, 'Disc Golf', '', ''),
  (50, 1, 'Board Games', 'Pummel Party', '');

-- 2025-09-20: Camping
UPDATE gatherings
SET activity = 'Other', game = 'Camping'
WHERE id = 51 AND date = '2025-09-20';

-- 2025-10-19: Video Games (Heavenly Bodies) + Board Games (Pummel Party)
UPDATE gatherings
SET activity = 'Video Games + Board Games', game = 'Heavenly Bodies', location = ''
WHERE id = 55 AND date = '2025-10-19';

DELETE FROM gathering_activities WHERE gathering_id = 55;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (55, 0, 'Video Games', 'Heavenly Bodies', ''),
  (55, 1, 'Board Games', 'Pummel Party', '');

-- 2025-10-26 & 2025-11-02: Lovers in a Dangerous Spacetime
UPDATE gatherings
SET activity = 'Video Games', game = 'Lovers in a Dangerous Spacetime'
WHERE id IN (56, 57) AND date IN ('2025-10-26', '2025-11-02');

UPDATE discord_record_metadata
SET event_title = 'Lovers in a Dangerous Spacetime'
WHERE gathering_id IN (56, 57);

-- 2025-12-08: All skipped (counts as absence for all 6, matching strike snapshot)
UPDATE discord_attendance
SET status = 'absent'
WHERE gathering_id = 61;

UPDATE discord_record_metadata
SET source_note = 'All skipped; counts as an absence for all members.'
WHERE gathering_id = 61;

-- 2026-03-16: Juice/Wine Night at Adam's House
UPDATE gatherings
SET activity = 'Other', game = 'Juice/Wine Night', location = 'Adam''s House'
WHERE id = 65 AND date = '2026-03-16';

-- 2026-03-29: Zombicide at Nathan's House
UPDATE gatherings
SET activity = 'Board Games', game = 'Zombicide', location = 'Nathan''s House'
WHERE id = 67 AND date = '2026-03-29';
