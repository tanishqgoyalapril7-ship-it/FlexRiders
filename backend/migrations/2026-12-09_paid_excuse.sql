-- FlexRiders: an excused campaign day can be paid anyway (streak continues, rider earns the daily rate,
-- still not a delivered day for the brand). Additive only; safe to run more than once.
ALTER TABLE campaign_daily_activities ADD COLUMN IF NOT EXISTS excuse_paid BOOLEAN DEFAULT FALSE;
