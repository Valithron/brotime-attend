-- Separate Unrecorded and Skipped historical gatherings from real Other events,
-- and apply confirmed date/detail/location corrections for 2025-04-27, 2025-09-20, and 2025-11-10.

-- 1. Relabel the 2 canceled/skipped nights as Skipped and fix stale Dec 8 note
UPDATE gatherings
SET activity = 'Skipped'
WHERE id = 54 AND date = '2025-10-12';

UPDATE gatherings
SET activity = 'Skipped', notes = 'All skipped; counts as an absence for all members.'
WHERE id = 61 AND date = '2025-12-08';

-- 2. Relabel the 29 blank historical Other nights as Unrecorded
UPDATE gatherings
SET activity = 'Unrecorded'
WHERE activity = 'Other'
  AND trim(game) = ''
  AND id NOT IN (54, 61)
  AND season_id IN (SELECT id FROM seasons WHERE imported = 1);

-- 3. 2025-04-26 -> Sunday 2025-04-27: Star Realms + wings at Nathan's House
UPDATE gatherings
SET date = '2025-04-27',
    activity = 'Board Games',
    game = 'Star Realms',
    location = 'Nathan''s House',
    notes = 'Board Games (Star Realms) and wings at Nathan''s House.'
WHERE id = 31 AND date IN ('2025-04-26', '2025-04-27');

UPDATE discord_record_metadata
SET event_title = 'Star Realms at Nathan''s house',
    source_note = 'Confirmed Sun Apr 27, 2025: Star Realms and wings at Nathan''s House.'
WHERE gathering_id = 31;

-- 4. 2025-09-20: Keep Saturday Camping, add party note
UPDATE gatherings
SET notes = 'Camping for Adam''s congratulations-on-having-a-baby party.'
WHERE id = 51 AND date = '2025-09-20';

-- 5. 2025-11-11 -> Monday 2025-11-10: Board Games at the Studio (Nathan absent)
UPDATE gatherings
SET date = '2025-11-10',
    activity = 'Board Games',
    location = 'Studio',
    notes = 'Board Games at the Studio (Nathan absent).'
WHERE id = 58 AND date IN ('2025-11-11', '2025-11-10');

UPDATE discord_record_metadata
SET event_title = 'Board Games at the Studio',
    source_note = 'Confirmed Mon Nov 10, 2025 (originally logged with Nov 11 date); Board Games at the Studio.'
WHERE gathering_id = 58;
