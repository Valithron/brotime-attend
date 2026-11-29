-- Backfill historical gatherings from #general Discord chat review (Nov 29, 2026).
-- Food stops and background stream notes are preserved in notes rather than extra Other activities.

-- Priority 1: Unrecorded -> recovered
UPDATE gatherings SET activity = 'Video Games', location = 'Nathan''s House' WHERE id = 1;
UPDATE gatherings SET activity = 'Video Games', location = 'Studio' WHERE id = 2;

UPDATE gatherings SET activity = 'Other + Board Games', game = 'Fire Pit & Hot Dogs', location = 'Adam''s House' WHERE id = 3;
DELETE FROM gathering_activities WHERE gathering_id = 3;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (3, 0, 'Other', 'Fire Pit & Hot Dogs', 'Adam''s House'),
  (3, 1, 'Board Games', '', 'Adam''s House');

UPDATE gatherings SET activity = 'Disc Golf + Video Games', game = 'Rampart', location = 'Rampart' WHERE id = 4;
DELETE FROM gathering_activities WHERE gathering_id = 4;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (4, 0, 'Disc Golf', 'Rampart', 'Rampart'),
  (4, 1, 'Video Games', 'Supermarket Together', 'Studio');

UPDATE gatherings SET activity = 'Video Games' WHERE id = 5;

UPDATE gatherings SET activity = 'Billiards', game = 'Pool', location = 'Rac''m', notes = 'Pool at Rac''m (low turnout; only Adam showed up).' WHERE id = 6;
UPDATE discord_record_metadata SET event_title = 'Pool at Rac''m' WHERE gathering_id = 6;

UPDATE gatherings SET activity = 'Video Games', game = 'Supermarket Together' WHERE id = 7;
UPDATE gatherings SET activity = 'Video Games', location = 'Adam''s House' WHERE id = 8;
UPDATE gatherings SET activity = 'Video Games', game = 'Call of Duty: Warzone', location = 'Studio', notes = 'No absences. Call of Duty: Warzone at Studio (Tyson vs. Jake Paul fight replay).' WHERE id = 9;

-- Winter 2024/2025 Sunday -> Monday date fixes confirmed in #general
UPDATE gatherings SET date = '2024-12-02', activity = 'Video Games' WHERE id = 11;
UPDATE discord_record_metadata SET date_confidence = 'explicit' WHERE gathering_id = 11;

UPDATE gatherings SET date = '2024-12-09' WHERE id = 12;
UPDATE discord_record_metadata SET date_confidence = 'explicit' WHERE gathering_id = 12;

UPDATE gatherings SET date = '2024-12-16', location = 'Studio' WHERE id = 13;
UPDATE discord_record_metadata SET date_confidence = 'explicit' WHERE gathering_id = 13;

UPDATE gatherings SET date = '2024-12-23', activity = 'Other', game = 'Sterling''s Birthday', notes = 'Sterling''s Birthday (foosball tournament planned).' WHERE id = 14;
UPDATE discord_record_metadata SET event_title = 'Sterling''s Birthday', date_confidence = 'explicit' WHERE gathering_id = 14;

UPDATE gatherings SET activity = 'Video Games', game = 'Marvel Rivals', location = 'Studio' WHERE id = 16;
UPDATE gatherings SET activity = 'Board Games', game = 'Plunder: A Pirate''s Life', location = 'Isaiah''s House' WHERE id = 17;
UPDATE gatherings SET activity = 'Video Games', location = 'Studio' WHERE id = 18;

UPDATE gatherings SET activity = 'Other + Movie Night', game = 'Foosball Tournament', location = 'Adam''s House' WHERE id = 19;
DELETE FROM gathering_activities WHERE gathering_id = 19;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (19, 0, 'Other', 'Foosball Tournament', 'Adam''s House'),
  (19, 1, 'Movie Night', 'Gladiator', 'Adam''s House');

UPDATE gatherings SET date = '2025-03-03', activity = 'Board Games', game = 'Plunder: A Pirate''s Life', location = 'Nathan''s House' WHERE id = 23;
UPDATE discord_record_metadata SET date_confidence = 'explicit' WHERE gathering_id = 23;

UPDATE gatherings SET activity = 'Video Games', game = 'StarCraft II' WHERE id = 24;
UPDATE gatherings SET location = 'Studio' WHERE id = 26;

UPDATE gatherings SET date = '2025-03-31', location = 'Studio' WHERE id = 27;
UPDATE discord_record_metadata SET date_confidence = 'explicit' WHERE gathering_id = 27;

UPDATE gatherings SET activity = 'Video Games', game = 'Risk of Rain 2', location = 'Nathan''s House' WHERE id = 28;
UPDATE gatherings SET activity = 'Video Games', game = '7 Days to Die', location = 'Studio', notes = 'Dinner at Slims beforehand, then 7 Days to Die at Studio.' WHERE id = 32;
UPDATE gatherings SET activity = 'Disc Golf', game = 'Rampart', location = 'Rampart', notes = 'Burritos at Tacos Del Gordo beforehand, then Disc Golf at Rampart.' WHERE id = 33;
UPDATE gatherings SET activity = 'Disc Golf' WHERE id = 35;

UPDATE gatherings SET activity = 'Video Games', game = 'Battlefield' WHERE id = 36;
DELETE FROM gathering_activities WHERE gathering_id = 36;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (36, 0, 'Video Games', 'Battlefield', ''),
  (36, 1, 'Video Games', 'Halo', '');

-- Priority 2: Partial records backfilled
UPDATE gatherings SET activity = 'Movie Night', game = 'Mickey 17', location = 'Roadhouse' WHERE id = 25;
UPDATE gatherings SET location = 'Studio' WHERE id = 30;

UPDATE gatherings SET activity = 'Other + Disc Golf + Video Games', game = 'Nathan''s Birthday', location = 'Studio', notes = 'Nathan''s Birthday: Disc Golf at Cottonwood, Five Guys dinner, then Video Games at Studio.' WHERE id = 34;
DELETE FROM gathering_activities WHERE gathering_id = 34;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (34, 0, 'Other', 'Nathan''s Birthday', ''),
  (34, 1, 'Disc Golf', 'Cottonwood', 'Cottonwood'),
  (34, 2, 'Video Games', '', 'Studio');

UPDATE gatherings SET activity = 'Billiards', game = 'Pool', location = 'The Crooked Cue' WHERE id = 37;

UPDATE gatherings SET date = '2025-06-22', activity = 'Video Games', game = 'Escape from Tarkov' WHERE id = 38;
UPDATE gatherings SET activity = 'Disc Golf', game = 'Cottonwood', location = 'Cottonwood' WHERE id = 39;
UPDATE gatherings SET location = 'Studio' WHERE id = 40;

UPDATE gatherings SET game = 'Falcon', location = 'Falcon' WHERE id = 41;
DELETE FROM gathering_activities WHERE gathering_id = 41;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (41, 0, 'Disc Golf', 'Falcon', 'Falcon'),
  (41, 1, 'Board Games', 'Zombicide', 'Nathan''s House');

UPDATE gatherings SET location = 'Studio' WHERE id = 42;
UPDATE gatherings SET location = 'Studio', notes = 'Aug 3, Helldivers at Studio (food at Slims).' WHERE id = 44;

UPDATE gatherings SET game = 'Cottonwood', location = 'Cottonwood' WHERE id = 50;
DELETE FROM gathering_activities WHERE gathering_id = 50;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (50, 0, 'Disc Golf', 'Cottonwood', 'Cottonwood'),
  (50, 1, 'Board Games', 'Pummel Party', 'Studio');

UPDATE gatherings SET location = 'Julian''s House' WHERE id = 52;
UPDATE gatherings SET location = 'Studio' WHERE id = 53;

UPDATE gatherings SET location = 'Studio' WHERE id = 55;
DELETE FROM gathering_activities WHERE gathering_id = 55;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (55, 0, 'Video Games', 'Heavenly Bodies', 'Studio'),
  (55, 1, 'Board Games', 'Pummel Party', 'Studio');

UPDATE gatherings SET location = 'Julian''s House' WHERE id = 56;
UPDATE gatherings SET location = 'Studio' WHERE id = 57;
UPDATE gatherings SET location = 'Studio' WHERE id = 59;
