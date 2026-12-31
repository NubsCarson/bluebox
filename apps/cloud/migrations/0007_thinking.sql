ALTER TABLE desk ADD COLUMN thinking_open INTEGER NOT NULL DEFAULT 0 CHECK (thinking_open IN (0, 1));

CREATE TABLE wallet_lines_with_thinking (
  account_id TEXT NOT NULL REFERENCES accounts (id),
  seq INTEGER NOT NULL CHECK (seq > 0),
  kind TEXT NOT NULL CHECK (kind IN ('payment', 'hold', 'finish', 'release', 'setting')),
  at INTEGER NOT NULL,
  day INTEGER NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  hold_id INTEGER,
  unspent INTEGER NOT NULL DEFAULT 0 CHECK (unspent >= 0),
  service TEXT CHECK (service IN ('Speaking', 'Listening', 'Calls', 'Thinking')),
  meter TEXT CHECK (meter IN ('SpokenLetters', 'HeardSeconds', 'CallSeconds', 'Tokens')),
  units INTEGER NOT NULL DEFAULT 0 CHECK (units >= 0),
  project_id TEXT,
  payment_id TEXT,
  PRIMARY KEY (account_id, seq),
  CHECK (kind <> 'hold' OR (hold_id IS NOT NULL AND service IS NOT NULL AND amount > 0)),
  CHECK (kind NOT IN ('finish', 'release') OR hold_id IS NOT NULL),
  CHECK (kind <> 'finish' OR amount >= 0)
) WITHOUT ROWID;

INSERT INTO wallet_lines_with_thinking
  (account_id, seq, kind, at, day, amount, hold_id, unspent, service, meter, units, project_id, payment_id)
SELECT account_id, seq, kind, at, day, amount, hold_id, unspent, service, meter, units, project_id, payment_id
FROM wallet_lines;

DROP TABLE wallet_lines;

ALTER TABLE wallet_lines_with_thinking RENAME TO wallet_lines;

CREATE UNIQUE INDEX a_job_starts_once ON wallet_lines (account_id, hold_id) WHERE kind = 'hold';
CREATE UNIQUE INDEX a_job_ends_once ON wallet_lines (account_id, hold_id) WHERE kind IN ('finish', 'release');

CREATE TRIGGER a_job_needs_an_open_desk BEFORE INSERT ON wallet_lines WHEN NEW.kind = 'hold'
BEGIN
  SELECT CASE
    WHEN desk.stopped = 1 THEN RAISE(ABORT, 'desk:STOPPED')
    WHEN NEW.service = 'Speaking' AND desk.speaking_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.service = 'Listening' AND desk.listening_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.service = 'Calls' AND desk.calls_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.service = 'Thinking' AND desk.thinking_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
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
