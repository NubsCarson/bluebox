ALTER TABLE plans ADD COLUMN card_said_no INTEGER NOT NULL DEFAULT 0 CHECK (card_said_no IN (0, 1));

CREATE TABLE keep_going (
  account_id TEXT PRIMARY KEY REFERENCES accounts (id),
  is_on INTEGER NOT NULL CHECK (is_on IN (0, 1)),
  month_limit INTEGER NOT NULL CHECK (month_limit > 0),
  month INTEGER NOT NULL DEFAULT 0 CHECK (month >= 0),
  added INTEGER NOT NULL DEFAULT 0 CHECK (added >= 0),
  asked INTEGER NOT NULL DEFAULT 0 CHECK (asked >= 0),
  ask_id TEXT,
  ask_card TEXT,
  ask_bill TEXT,
  asked_at INTEGER NOT NULL DEFAULT 0,
  problem TEXT CHECK (problem IN ('CardSaidNo', 'NeedsYou', 'NoCard')),
  seq INTEGER NOT NULL CHECK (seq > 0),
  CHECK (asked = 0 OR (ask_id IS NOT NULL AND ask_card IS NOT NULL AND asked_at > 0))
);

CREATE INDEX money_on_its_way ON keep_going (asked_at) WHERE asked > 0;

CREATE TABLE customer_letters (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  subject TEXT NOT NULL,
  text TEXT NOT NULL,
  at INTEGER NOT NULL,
  sent_at INTEGER
);

CREATE INDEX letters_not_sent_yet ON customer_letters (at) WHERE sent_at IS NULL;
