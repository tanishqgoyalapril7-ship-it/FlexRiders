-- Cities for the admin city switcher. Riders, brands and campaigns each get a city; everything that exists today
-- is in Gurugram. The other cities start as Coming soon (admins mark them Live in Admin → Cities).
BEGIN;

CREATE TABLE IF NOT EXISTS cities (
    id SERIAL PRIMARY KEY,
    name VARCHAR(80) NOT NULL UNIQUE,
    state VARCHAR(80),
    status VARCHAR(20) NOT NULL DEFAULT 'LIVE',
    created_at TIMESTAMP DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_cities_id ON cities (id);
ALTER TABLE cities ENABLE ROW LEVEL SECURITY;  -- Like every table: no public REST access

ALTER TABLE riders    ADD COLUMN IF NOT EXISTS city_id INTEGER REFERENCES cities (id);
ALTER TABLE brands    ADD COLUMN IF NOT EXISTS city_id INTEGER REFERENCES cities (id);
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS city_id INTEGER REFERENCES cities (id);
CREATE INDEX IF NOT EXISTS ix_riders_city_id    ON riders (city_id);
CREATE INDEX IF NOT EXISTS ix_brands_city_id    ON brands (city_id);
CREATE INDEX IF NOT EXISTS ix_campaigns_city_id ON campaigns (city_id);

INSERT INTO cities (name, state, status) VALUES
    ('Gurugram',   'Haryana',   'LIVE'),
    ('Rewari',     'Haryana',   'COMING_SOON'),
    ('Mohali',     'Punjab',    'COMING_SOON'),
    ('Chandigarh', 'Chandigarh','COMING_SOON'),
    ('Hyderabad',  'Telangana', 'COMING_SOON'),
    ('Bengaluru',  'Karnataka', 'COMING_SOON')
ON CONFLICT (name) DO NOTHING;

UPDATE riders    SET city_id = (SELECT id FROM cities WHERE name = 'Gurugram') WHERE city_id IS NULL;
UPDATE brands    SET city_id = (SELECT id FROM cities WHERE name = 'Gurugram') WHERE city_id IS NULL;
UPDATE campaigns SET city_id = (SELECT id FROM cities WHERE name = 'Gurugram') WHERE city_id IS NULL;

COMMIT;
