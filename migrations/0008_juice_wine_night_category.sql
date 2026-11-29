-- Promote Juice/Wine Night to its own category and update 2026-03-16 (#65)
-- to Juice/Wine Night (Juice) + Board Games (Pummel Party) at Adam's House.

UPDATE gatherings
SET activity = 'Juice/Wine Night + Board Games',
    game = 'Juice',
    location = 'Adam''s House',
    notes = 'Juice night and Pummel Party at Adam''s House.'
WHERE id = 65 AND date = '2026-03-16';

DELETE FROM gathering_activities WHERE gathering_id = 65;
INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES
  (65, 0, 'Juice/Wine Night', 'Juice', 'Adam''s House'),
  (65, 1, 'Board Games', 'Pummel Party', 'Adam''s House');

UPDATE discord_record_metadata
SET event_title = 'Juice Night and Pummel Party at Adam''s'
WHERE gathering_id = 65;
