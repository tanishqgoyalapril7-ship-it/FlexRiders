-- FlexRiders: brands use the same support chat as riders (admin dashboard → Support), instead of email.
-- A conversation belongs to a rider OR a brand. Additive and safe to run more than once.
ALTER TABLE support_conversations ALTER COLUMN rider_id DROP NOT NULL;
ALTER TABLE support_conversations ADD COLUMN IF NOT EXISTS brand_id INTEGER REFERENCES brands (id);
CREATE INDEX IF NOT EXISTS ix_support_conversations_brand_id ON support_conversations (brand_id);
