-- Fresh install. Existing databases: run migration_accounts.sql instead.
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

CREATE TABLE IF NOT EXISTS licenses (
  key_hash TEXT PRIMARY KEY,
  key_ciphertext TEXT NOT NULL,
  key_iv TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('free24', 'lifetime')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  email TEXT NOT NULL,
  expires_at TEXT,
  order_id TEXT UNIQUE,
  claim_id TEXT UNIQUE,
  account_id TEXT,
  hwid_hash TEXT,
  email_sent_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_licenses_email ON licenses(email);
CREATE INDEX IF NOT EXISTS idx_licenses_status ON licenses(status);
CREATE INDEX IF NOT EXISTS idx_licenses_account ON licenses(account_id);

CREATE TABLE IF NOT EXISTS orders (
  order_id TEXT PRIMARY KEY,
  stripe_session_id TEXT NOT NULL UNIQUE,
  payment_intent TEXT UNIQUE,
  email TEXT NOT NULL,
  account_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'refunded', 'failed')),
  paid_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stripe_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS offerwall_claims (
  claim_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'issued', 'reversed')),
  key_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS offerwall_transactions (
  trans_id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL,
  reward TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('credited', 'reversed')),
  key_hash TEXT,
  created_at TEXT NOT NULL
);
