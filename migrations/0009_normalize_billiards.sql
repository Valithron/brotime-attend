-- Normalize Billiards / Pool terminology to Billiards across historical records.

UPDATE gatherings
SET activity = 'Billiards'
WHERE LOWER(TRIM(activity)) = 'pool'
   OR (LOWER(TRIM(activity)) = 'billiards' AND activity COLLATE BINARY != 'Billiards');

UPDATE gatherings
SET game = 'Billiards'
WHERE LOWER(TRIM(game)) = 'pool'
   OR (LOWER(TRIM(game)) = 'billiards' AND game COLLATE BINARY != 'Billiards');

UPDATE gathering_activities
SET activity = 'Billiards'
WHERE LOWER(TRIM(activity)) = 'pool'
   OR (LOWER(TRIM(activity)) = 'billiards' AND activity COLLATE BINARY != 'Billiards');

UPDATE gathering_activities
SET game = 'Billiards'
WHERE LOWER(TRIM(game)) = 'pool'
   OR (LOWER(TRIM(game)) = 'billiards' AND game COLLATE BINARY != 'Billiards');

UPDATE gatherings
SET notes = REPLACE(notes, 'Pool at Rac''m', 'Billiards at Rac''m')
WHERE id = 6 AND notes LIKE 'Pool at Rac''m%';

UPDATE discord_record_metadata
SET event_title = 'Billiards at Rac''m'
WHERE gathering_id = 6 AND event_title = 'Pool at Rac''m';
