-- Travel time around commitments (anchors).
-- travel_time_before: minutes reserved before start_time (getting there).
-- travel_time_after:  minutes reserved after end_time (getting back).
-- Multiples of 5, 0 (none) to 60. Safe to re-run.

ALTER TABLE commitments ADD COLUMN IF NOT EXISTS travel_time_before INTEGER NOT NULL DEFAULT 0;
ALTER TABLE commitments ADD COLUMN IF NOT EXISTS travel_time_after INTEGER NOT NULL DEFAULT 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'commitments_travel_time_before_range'
    ) THEN
        ALTER TABLE commitments
            ADD CONSTRAINT commitments_travel_time_before_range
            CHECK (travel_time_before BETWEEN 0 AND 60);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'commitments_travel_time_after_range'
    ) THEN
        ALTER TABLE commitments
            ADD CONSTRAINT commitments_travel_time_after_range
            CHECK (travel_time_after BETWEEN 0 AND 60);
    END IF;
END $$;
