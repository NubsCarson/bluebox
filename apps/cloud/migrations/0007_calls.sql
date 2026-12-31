ALTER TABLE desk ADD COLUMN calls_open INTEGER NOT NULL DEFAULT 0 CHECK (calls_open IN (0, 1));

CREATE TABLE wallet_lines_with_calls (
  account_id TEXT NOT NULL REFERENCES accounts (id),
  seq INTEGER NOT NULL CHECK (seq > 0),
  kind TEXT NOT NULL CHECK (kind IN ('payment', 'hold', 'finish', 'release', 'setting')),
  at INTEGER NOT NULL,
  day INTEGER NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  hold_id INTEGER,
  unspent INTEGER NOT NULL DEFAULT 0 CHECK (unspent >= 0),
  service TEXT CHECK (service IN ('Speaking', 'Listening', 'Thinking', 'Calls')),
  meter TEXT CHECK (meter IN ('SpokenLetters', 'HeardSeconds', 'Tokens', 'CallSeconds')),
  units INTEGER NOT NULL DEFAULT 0 CHECK (units >= 0),
  project_id TEXT,
  payment_id TEXT,
  PRIMARY KEY (account_id, seq),
  CHECK (kind <> 'hold' OR (hold_id IS NOT NULL AND service IS NOT NULL AND amount > 0)),
  CHECK (kind NOT IN ('finish', 'release') OR hold_id IS NOT NULL),
  CHECK (kind <> 'finish' OR amount >= 0)
) WITHOUT ROWID;

INSERT INTO wallet_lines_with_calls
  (account_id, seq, kind, at, day, amount, hold_id, unspent, service, meter, units, project_id, payment_id)
SELECT account_id, seq, kind, at, day, amount, hold_id, unspent, service, meter, units, project_id, payment_id
FROM wallet_lines;

DROP TABLE wallet_lines;

ALTER TABLE wallet_lines_with_calls RENAME TO wallet_lines;

CREATE UNIQUE INDEX a_job_starts_once ON wallet_lines (account_id, hold_id) WHERE kind = 'hold';
CREATE UNIQUE INDEX a_job_ends_once ON wallet_lines (account_id, hold_id) WHERE kind IN ('finish', 'release');

CREATE TRIGGER a_job_needs_an_open_desk BEFORE INSERT ON wallet_lines WHEN NEW.kind = 'hold'
BEGIN
  SELECT CASE
    WHEN desk.stopped = 1 THEN RAISE(ABORT, 'desk:STOPPED')
    WHEN NEW.service = 'Speaking' AND desk.speaking_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.service = 'Listening' AND desk.listening_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.service = 'Thinking' AND desk.thinking_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.service = 'Calls' AND desk.calls_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.day < desk.day THEN RAISE(ABORT, 'desk:HOUSE_LIMIT')
    WHEN (CASE WHEN desk.day = NEW.day THEN desk.day_total ELSE 0 END) + NEW.amount > desk.day_limit
      THEN RAISE(ABORT, 'desk:HOUSE_LIMIT')
  END
  FROM desk WHERE id = 1;
  UPDATE desk SET
    day_total = (CASE WHEN day = NEW.day THEN day_total ELSE 0 END) + NEW.amount,
    day = NEW.day
  WHERE id = 1;
END;

CREATE TRIGGER a_finished_job_gives_the_rest_back AFTER INSERT ON wallet_lines
WHEN NEW.kind = 'finish' AND NEW.unspent > 0
BEGIN
  UPDATE desk SET day_total = MAX(0, day_total - NEW.unspent)
  WHERE id = 1 AND day = NEW.day;
END;

CREATE TABLE call_time (
  account_id TEXT PRIMARY KEY REFERENCES accounts (id),
  free_left INTEGER NOT NULL CHECK (free_left >= 0),
  free_used INTEGER NOT NULL DEFAULT 0 CHECK (free_used >= 0),
  granted_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE voice_copies (
  account_id TEXT PRIMARY KEY REFERENCES accounts (id),
  provider_id TEXT NOT NULL,
  said TEXT NOT NULL,
  created_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE calls (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  project_id TEXT NOT NULL,
  number TEXT NOT NULL,
  task TEXT NOT NULL,
  voice TEXT NOT NULL,
  voice_ref TEXT,
  status TEXT NOT NULL CHECK (status IN ('starting', 'ringing', 'talking', 'done', 'failed')),
  secret TEXT NOT NULL,
  carrier_id TEXT,
  free_held INTEGER NOT NULL DEFAULT 0 CHECK (free_held >= 0),
  paid_held INTEGER NOT NULL DEFAULT 0 CHECK (paid_held >= 0),
  hold_id INTEGER,
  hold_amount INTEGER NOT NULL DEFAULT 0 CHECK (hold_amount >= 0),
  hold_day INTEGER NOT NULL DEFAULT 0,
  house_day INTEGER NOT NULL DEFAULT 0,
  house_amount INTEGER NOT NULL DEFAULT 0 CHECK (house_amount >= 0),
  seconds INTEGER NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  free_used INTEGER NOT NULL DEFAULT 0 CHECK (free_used >= 0),
  charged INTEGER NOT NULL DEFAULT 0 CHECK (charged >= 0),
  result TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  ended_at INTEGER
) WITHOUT ROWID;

CREATE UNIQUE INDEX one_call_at_a_time ON calls (account_id) WHERE status IN ('starting', 'ringing', 'talking');
CREATE INDEX calls_by_account ON calls (account_id, created_at);
CREATE INDEX calls_still_running ON calls (created_at) WHERE status IN ('starting', 'ringing', 'talking');

CREATE TABLE call_turns (
  call_id TEXT NOT NULL REFERENCES calls (id),
  turn INTEGER NOT NULL CHECK (turn >= 0),
  who TEXT NOT NULL CHECK (who IN ('bluebox', 'them')),
  words TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (call_id, turn)
) WITHOUT ROWID;
