CREATE TABLE mcp_oauth_clients (
  id TEXT PRIMARY KEY,
  secret_hash TEXT,
  name TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,
  auth_method TEXT NOT NULL CHECK (auth_method IN ('none', 'client_secret_basic', 'client_secret_post')),
  surface TEXT NOT NULL CHECK (surface IN ('full', 'openai')),
  kind TEXT NOT NULL CHECK (kind IN ('dcr', 'cimd')),
  created_at INTEGER NOT NULL
);

CREATE TABLE mcp_oauth_auth_requests (
  id TEXT PRIMARY KEY,
  browser_hash TEXT NOT NULL,
  csrf_hash TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES mcp_oauth_clients (id) ON DELETE CASCADE,
  redirect_uri TEXT NOT NULL,
  state TEXT,
  code_challenge TEXT NOT NULL,
  scopes TEXT NOT NULL,
  resource TEXT NOT NULL,
  channel TEXT CHECK (channel IS NULL OR channel IN ('email', 'phone')),
  challenge_id TEXT,
  contact_masked TEXT,
  account_id TEXT REFERENCES accounts (id) ON DELETE CASCADE,
  step TEXT NOT NULL CHECK (step IN ('sign_in', 'code', 'consent')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX mcp_oauth_auth_requests_expires ON mcp_oauth_auth_requests (expires_at);

CREATE TABLE mcp_oauth_grants (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES mcp_oauth_clients (id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  scopes TEXT NOT NULL,
  resource TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX mcp_oauth_grants_account ON mcp_oauth_grants (account_id, revoked_at);

CREATE TABLE mcp_oauth_codes (
  hash TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL REFERENCES mcp_oauth_grants (id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  resource TEXT NOT NULL,
  scopes TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

CREATE INDEX mcp_oauth_codes_grant ON mcp_oauth_codes (grant_id);

CREATE TABLE mcp_oauth_tokens (
  hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
  grant_id TEXT NOT NULL REFERENCES mcp_oauth_grants (id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  resource TEXT NOT NULL,
  scopes TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  rotated_at INTEGER
);

CREATE INDEX mcp_oauth_tokens_grant ON mcp_oauth_tokens (grant_id);
CREATE INDEX mcp_oauth_tokens_expires ON mcp_oauth_tokens (expires_at);

CREATE TABLE mcp_oauth_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  client_id TEXT,
  grant_id TEXT,
  account_id TEXT,
  detail TEXT
);

CREATE INDEX mcp_oauth_audit_at ON mcp_oauth_audit (at);
