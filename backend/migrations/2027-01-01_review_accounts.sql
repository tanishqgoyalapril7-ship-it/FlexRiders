-- Google Play review logins (Play Console → Sign in details): the admin panel can't delete, deactivate,
-- suspend or reset them. Set per login: UPDATE users SET is_review_account = TRUE WHERE email = '...';
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_review_account BOOLEAN NOT NULL DEFAULT FALSE;
