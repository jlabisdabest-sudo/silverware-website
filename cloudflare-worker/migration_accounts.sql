-- Only for a D1 database made from the OLD schema. A fresh database: run schema.sql instead.
--   wrangler d1 execute silverware-licenses --remote --file=migration_accounts.sql
ALTER TABLE licenses ADD COLUMN account_id TEXT;
ALTER TABLE orders ADD COLUMN account_id TEXT;
ALTER TABLE licenses ADD COLUMN hwid_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_licenses_account ON licenses(account_id);

CREATE TABLE IF NOT EXISTS accounts (
  account_id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  username TEXT,
  username_lc TEXT UNIQUE,
  google_sub TEXT UNIQUE,
  pw_hash TEXT NOT NULL,
  pw_salt TEXT NOT NULL,
  pw_iter INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions(account_id);
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- If you ALREADY created the accounts table from an earlier version, run these instead of the CREATE above:
-- ALTER TABLE accounts ADD COLUMN username TEXT;
-- ALTER TABLE accounts ADD COLUMN username_lc TEXT;
-- ALTER TABLE accounts ADD COLUMN google_sub TEXT;
-- CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_username ON accounts(username_lc);
-- CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_google ON accounts(google_sub);
