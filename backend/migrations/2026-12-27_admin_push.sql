-- FlexRiders: admin alerts (Web Push). One row per phone/laptop where an admin turned on alerts.
-- Additive only; safe to run more than once.
CREATE TABLE IF NOT EXISTS admin_push_subscriptions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users (id),
    endpoint TEXT NOT NULL,
    p256dh VARCHAR(200) NOT NULL,
    auth VARCHAR(100) NOT NULL,
    user_agent VARCHAR(300),
    created_at TIMESTAMP DEFAULT (NOW() AT TIME ZONE 'utc')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_push_endpoint ON admin_push_subscriptions (endpoint);
CREATE INDEX IF NOT EXISTS ix_admin_push_subscriptions_user_id ON admin_push_subscriptions (user_id);
CREATE INDEX IF NOT EXISTS ix_admin_push_subscriptions_id ON admin_push_subscriptions (id);

-- Supabase: keep the table off its REST API, like the other tables.
ALTER TABLE admin_push_subscriptions ENABLE ROW LEVEL SECURITY;
