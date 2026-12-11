BEGIN;
ALTER TABLE meeting_internal.capture DROP CONSTRAINT IF EXISTS capture_livekit_sid_key;
COMMIT;
