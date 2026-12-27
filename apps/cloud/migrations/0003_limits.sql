ALTER TABLE links ADD COLUMN connected_at INTEGER;
ALTER TABLE links ADD COLUMN start_month INTEGER NOT NULL DEFAULT 0;
ALTER TABLE links ADD COLUMN start_requests INTEGER NOT NULL DEFAULT 0 CHECK (start_requests >= 0);
ALTER TABLE links ADD COLUMN start_minutes INTEGER NOT NULL DEFAULT 0 CHECK (start_minutes >= 0);

CREATE TABLE link_use (
  account_id TEXT NOT NULL REFERENCES accounts (id),
  month INTEGER NOT NULL,
  requests INTEGER NOT NULL CHECK (requests >= 0),
  minutes INTEGER NOT NULL CHECK (minutes >= 0),
  PRIMARY KEY (account_id, month)
) WITHOUT ROWID;

ALTER TABLE accounts ADD COLUMN email_mark TEXT;
CREATE INDEX accounts_by_mark ON accounts (email_mark) WHERE email_mark IS NOT NULL;

CREATE TABLE mark_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  value TEXT NOT NULL
);

INSERT INTO mark_key (id, value) VALUES (1, lower(hex(randomblob(32))));

ALTER TABLE orders ADD COLUMN done_at INTEGER;
