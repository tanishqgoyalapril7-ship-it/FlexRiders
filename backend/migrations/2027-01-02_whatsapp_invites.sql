-- WhatsApp community invites from the dashboard: the invite link/message (Settings) and when each rider
-- was sent the invite. Run before deploying the code that uses them.
ALTER TABLE riders ADD COLUMN IF NOT EXISTS whatsapp_invited_at TIMESTAMP;

CREATE TABLE IF NOT EXISTS app_settings (
    key VARCHAR(60) PRIMARY KEY,
    value TEXT,
    updated_by_id INTEGER REFERENCES users(id),
    updated_at TIMESTAMP
);
-- Like every public table: not readable through Supabase's REST API (the backend owns the table).
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
