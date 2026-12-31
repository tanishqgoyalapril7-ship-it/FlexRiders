-- Campaign Features & Tracking Configuration (one row per campaign; a campaign without a row keeps
-- today's behaviour). Also: the Afternoon photo slot needs no schema change (slot is VARCHAR(10)), and
-- proof photos can now carry where and when the phone took them.
CREATE TABLE IF NOT EXISTS campaign_feature_configs (
    id SERIAL PRIMARY KEY,
    campaign_id INTEGER NOT NULL UNIQUE REFERENCES campaigns(id) ON DELETE CASCADE,
    features TEXT NOT NULL DEFAULT '{}',
    photo_slots TEXT,
    tracking_interval_sec INTEGER,
    updated_by_id INTEGER REFERENCES users(id),
    created_at TIMESTAMP DEFAULT (now() AT TIME ZONE 'utc'),
    updated_at TIMESTAMP DEFAULT (now() AT TIME ZONE 'utc')
);
CREATE INDEX IF NOT EXISTS ix_campaign_feature_configs_id ON campaign_feature_configs (id);
CREATE INDEX IF NOT EXISTS ix_campaign_feature_configs_campaign_id ON campaign_feature_configs (campaign_id);

ALTER TABLE campaign_activity_photos ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE campaign_activity_photos ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE campaign_activity_photos ADD COLUMN IF NOT EXISTS location_accuracy_m DOUBLE PRECISION;
ALTER TABLE campaign_activity_photos ADD COLUMN IF NOT EXISTS captured_at TIMESTAMP;
