BEGIN;
ALTER TABLE meeting_internal.recording ADD COLUMN IF NOT EXISTS stop_requested_at timestamptz;
ALTER TABLE meeting_internal.recording ADD COLUMN IF NOT EXISTS failure_reason text;
ALTER TABLE meeting_internal.capture ADD COLUMN IF NOT EXISTS transcript_deleted_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS meeting_capture_one_open_sid ON meeting_internal.capture (livekit_sid) WHERE ended_at IS NULL;
COMMIT;
