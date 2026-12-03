ALTER TABLE pending_signups DROP COLUMN IF EXISTS terms_version, DROP COLUMN IF EXISTS age_attested_at;
ALTER TABLE users DROP COLUMN IF EXISTS terms_version, DROP COLUMN IF EXISTS age_attested_at;
