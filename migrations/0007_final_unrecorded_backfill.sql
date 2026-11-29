-- Manual Discord backfill for Feb 2, Feb 10, Mar 23, and Mar 31, 2025.

-- #20: Sun 2025-02-02 -> Board Games (Plunder: A Pirate's Life) at Studio
UPDATE gatherings
SET activity = 'Board Games', game = 'Plunder: A Pirate''s Life', location = 'Studio'
WHERE id = 20;
UPDATE discord_record_metadata
SET event_title = 'Plunder at the Studio', date_confidence = 'explicit'
WHERE gathering_id = 20;

-- #21: Mon 2025-02-10 -> Video Games (Marvel Rivals) at Studio
UPDATE gatherings
SET date = '2025-02-10', activity = 'Video Games', game = 'Marvel Rivals', location = 'Studio', notes = 'Video Games at Studio (likely Marvel Rivals).'
WHERE id = 21;
UPDATE discord_record_metadata
SET event_title = 'Marvel Rivals at the Studio', date_confidence = 'explicit'
WHERE gathering_id = 21;

-- #26: Sun 2025-03-23 -> Video Games at Studio (specific title unknown)
UPDATE gatherings
SET activity = 'Video Games', location = 'Studio'
WHERE id = 26;
UPDATE discord_record_metadata
SET event_title = 'Games at the Studio'
WHERE gathering_id = 26;

-- #27: Mon 2025-03-31 -> Video Games (Hell Let Loose) at Studio
UPDATE gatherings
SET activity = 'Video Games', game = 'Hell Let Loose', location = 'Studio'
WHERE id = 27;
UPDATE discord_record_metadata
SET event_title = 'Hell Let Loose at the Studio', date_confidence = 'explicit'
WHERE gathering_id = 27;

-- #12: Mon 2024-12-09 -> Movie Night (Blade Runner 2049) at Sterling's House
UPDATE gatherings
SET activity = 'Movie Night', game = 'Blade Runner 2049', location = 'Sterling''s House'
WHERE id = 12;
UPDATE discord_record_metadata
SET event_title = 'Blade Runner 2049 at Sterling''s House', date_confidence = 'explicit'
WHERE gathering_id = 12;
