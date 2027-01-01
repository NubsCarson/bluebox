ALTER TABLE calls ADD COLUMN ending INTEGER NOT NULL DEFAULT 0 CHECK (ending IN (0, 1));
ALTER TABLE calls ADD COLUMN broke INTEGER NOT NULL DEFAULT 0 CHECK (broke IN (0, 1));
ALTER TABLE voice_copies ADD COLUMN clip_mark TEXT NOT NULL DEFAULT '';

CREATE TABLE free_calls_given (
  mailbox_mark TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id)
) WITHOUT ROWID;

CREATE INDEX free_calls_given_by_account ON free_calls_given (account_id);

DELETE FROM call_time WHERE free_used = 0 AND free_left > 0;

CREATE TABLE leftovers (
  kind TEXT NOT NULL CHECK (kind IN ('recording', 'voice', 'voice-name')),
  id TEXT NOT NULL,
  since INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, id)
) WITHOUT ROWID;

DROP TRIGGER a_finished_job_gives_the_rest_back;

CREATE TRIGGER a_finished_job_gives_the_rest_back AFTER INSERT ON wallet_lines
WHEN NEW.unspent > 0 AND (NEW.kind = 'finish' OR (NEW.kind = 'release' AND NEW.service = 'Calls'))
BEGIN
  UPDATE desk SET day_total = MAX(0, day_total - NEW.unspent)
  WHERE id = 1 AND day = NEW.day;
END;

CREATE TRIGGER a_call_needs_an_open_desk BEFORE INSERT ON calls
BEGIN
  SELECT RAISE(ABORT, 'desk:SIGN_IN')
  WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE id = NEW.account_id AND closed_at IS NULL);
  SELECT RAISE(ABORT, 'desk:CALL_RUNNING')
  WHERE EXISTS (SELECT 1 FROM calls WHERE account_id = NEW.account_id AND status IN ('starting', 'ringing', 'talking'));
  SELECT RAISE(ABORT, 'desk:BUSY')
  WHERE NEW.free_held > COALESCE((SELECT free_left FROM call_time WHERE account_id = NEW.account_id), 0);
  SELECT RAISE(ABORT, 'desk:STOPPED')
  WHERE EXISTS (SELECT 1 FROM wallets WHERE account_id = NEW.account_id AND json_extract(state, '$.stopped'));
  SELECT RAISE(ABORT, 'desk:FROZEN')
  WHERE EXISTS (SELECT 1 FROM wallets WHERE account_id = NEW.account_id AND json_extract(state, '$.frozen'));
  SELECT CASE
    WHEN desk.stopped = 1 THEN RAISE(ABORT, 'desk:STOPPED')
    WHEN desk.calls_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.house_day < desk.day THEN RAISE(ABORT, 'desk:HOUSE_LIMIT')
    WHEN (CASE WHEN desk.day = NEW.house_day THEN desk.day_total ELSE 0 END) + NEW.house_amount > desk.day_limit
      THEN RAISE(ABORT, 'desk:HOUSE_LIMIT')
  END
  FROM desk WHERE id = 1;
  UPDATE desk SET
    day_total = (CASE WHEN day = NEW.house_day THEN day_total ELSE 0 END) + NEW.house_amount,
    day = NEW.house_day
  WHERE id = 1;
  UPDATE call_time SET free_left = free_left - NEW.free_held WHERE account_id = NEW.account_id;
END;

CREATE TRIGGER a_call_ends_once BEFORE UPDATE OF status ON calls WHEN NEW.status IN ('done', 'failed')
BEGIN
  SELECT RAISE(ABORT, 'desk:NOT_FOUND') WHERE OLD.status IN ('done', 'failed');
  SELECT RAISE(ABORT, 'desk:BUSY') WHERE NEW.broke <> OLD.broke;
END;

CREATE TRIGGER an_ended_call_gives_the_rest_back AFTER UPDATE OF status ON calls WHEN NEW.status IN ('done', 'failed')
BEGIN
  UPDATE call_time SET free_left = free_left + NEW.free_held - NEW.free_used, free_used = free_used + NEW.free_used
  WHERE account_id = NEW.account_id;
  UPDATE desk SET day_total = MAX(0, day_total - (OLD.house_amount - NEW.house_amount))
  WHERE id = 1 AND day = NEW.house_day;
END;
