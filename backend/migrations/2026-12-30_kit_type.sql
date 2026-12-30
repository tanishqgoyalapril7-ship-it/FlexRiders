-- Brand kit type per campaign: TSHIRT (default, all existing kits) or JACKET (winter).
-- Only the wording changes; sizes, pickup and return work the same.
ALTER TABLE campaign_brand_kits ADD COLUMN IF NOT EXISTS kit_type VARCHAR(10) NOT NULL DEFAULT 'TSHIRT';
ALTER TABLE campaign_brand_kits DROP CONSTRAINT IF EXISTS campaign_brand_kits_kit_type_check;
ALTER TABLE campaign_brand_kits ADD CONSTRAINT campaign_brand_kits_kit_type_check CHECK (kit_type IN ('TSHIRT', 'JACKET'));
