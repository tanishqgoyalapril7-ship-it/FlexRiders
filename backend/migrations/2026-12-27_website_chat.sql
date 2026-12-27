-- FlexRiders: website chat. Visitors chat from flexriders.in; admins answer in the dashboard (Enquiries).
-- Additive only (new columns with defaults, one new table); safe to run more than once.
ALTER TABLE brand_enquiries ADD COLUMN IF NOT EXISTS chat_token_hash VARCHAR(64);
ALTER TABLE brand_enquiries ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMP;
ALTER TABLE brand_enquiries ADD COLUMN IF NOT EXISTS admin_last_read_id INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS ix_brand_enquiries_chat_token_hash ON brand_enquiries (chat_token_hash);

CREATE TABLE IF NOT EXISTS enquiry_messages (
    id SERIAL PRIMARY KEY,
    enquiry_id INTEGER NOT NULL REFERENCES brand_enquiries (id),
    sender_type VARCHAR(10) NOT NULL,
    sender_name VARCHAR(120),
    body TEXT NOT NULL,
    emailed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'utc')
);
CREATE INDEX IF NOT EXISTS ix_enquiry_messages_enquiry_id ON enquiry_messages (enquiry_id);
CREATE INDEX IF NOT EXISTS ix_enquiry_messages_created_at ON enquiry_messages (created_at);
CREATE INDEX IF NOT EXISTS ix_enquiry_messages_id ON enquiry_messages (id);

-- Supabase: tables in "public" are reachable through its REST API unless RLS is on. The app connects
-- directly (not via that API), so enable RLS with no policies, like the other tables.
ALTER TABLE enquiry_messages ENABLE ROW LEVEL SECURITY;
