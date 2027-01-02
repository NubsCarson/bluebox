ALTER TABLE accounts ADD COLUMN phone_hash TEXT;
ALTER TABLE accounts ADD COLUMN phone_masked TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN phone_verified_at INTEGER;

CREATE UNIQUE INDEX accounts_phone_hash_unique ON accounts (phone_hash) WHERE phone_hash IS NOT NULL;

CREATE TABLE phone_auth_codes (
  id TEXT PRIMARY KEY,
  phone_hash TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  phone_masked TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0 CHECK (tries BETWEEN 0 AND 5),
  agent_pair_code TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
) WITHOUT ROWID;

CREATE INDEX phone_auth_codes_by_phone ON phone_auth_codes (phone_hash, created_at);
CREATE INDEX phone_auth_codes_by_expiry ON phone_auth_codes (expires_at);

CREATE TABLE phone_auth_agent_handoffs (
  pair_code TEXT PRIMARY KEY,
  proof_hash TEXT NOT NULL DEFAULT '',
  account_id TEXT REFERENCES accounts (id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'claimed')),
  created_at INTEGER NOT NULL,
  verified_at INTEGER,
  claimed_at INTEGER,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE INDEX phone_auth_agent_handoffs_by_account ON phone_auth_agent_handoffs (account_id);

CREATE TABLE phone_free_call_grants (
  phone_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  granted_at INTEGER NOT NULL
) WITHOUT ROWID;
