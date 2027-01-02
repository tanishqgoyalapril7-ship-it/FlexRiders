-- Official WhatsApp Business API sends (dashboard → Riders → Send on WhatsApp). Run before deploying the
-- code that uses it.
CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id SERIAL PRIMARY KEY,
    rider_id INTEGER NOT NULL REFERENCES riders(id),
    phone VARCHAR(20) NOT NULL,
    template_name VARCHAR(120) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    error TEXT,
    wa_message_id VARCHAR(120),
    claimed_at TIMESTAMP,
    created_by_id INTEGER REFERENCES users(id),
    created_at TIMESTAMP DEFAULT NOW(),
    sent_at TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_whatsapp_messages_rider_id ON whatsapp_messages (rider_id);
CREATE INDEX IF NOT EXISTS ix_whatsapp_messages_template_name ON whatsapp_messages (template_name);
CREATE INDEX IF NOT EXISTS ix_whatsapp_messages_status ON whatsapp_messages (status);
CREATE INDEX IF NOT EXISTS ix_whatsapp_messages_sent_at ON whatsapp_messages (sent_at);
CREATE INDEX IF NOT EXISTS ix_whatsapp_messages_id ON whatsapp_messages (id);
-- Like every public table: not readable through Supabase's REST API (the backend owns the table).
ALTER TABLE whatsapp_messages ENABLE ROW LEVEL SECURITY;
