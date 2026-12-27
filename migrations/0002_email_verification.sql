-- Silverware email verification migration.
-- Run this ONCE against the production D1 database bound as LICENSES.
-- Existing accounts are marked verified to avoid locking out current users.
ALTER TABLE accounts ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1;
ALTER TABLE accounts ADD COLUMN email_verified_at TEXT;

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(account_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_account
ON email_verification_tokens(account_id);

CREATE INDEX IF NOT EXISTS idx_email_verification_tokens_expiry
ON email_verification_tokens(expires_at);
