-- Run ONCE on an existing database that was created from the old schema.sql:
--   wrangler d1 execute silverware-licenses --remote --file=migration_accounts.sql
ALTER TABLE licenses ADD COLUMN account_id TEXT;
ALTER TABLE orders ADD COLUMN account_id TEXT;
CREATE INDEX IF NOT EXISTS idx_licenses_account ON licenses(account_id);

CREATE TABLE IF NOT EXISTS accounts (
  account_id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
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
