CREATE TABLE never_said (
  number_hash TEXT NOT NULL,
  said_by TEXT NOT NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (number_hash, said_by)
) WITHOUT ROWID;

CREATE INDEX never_said_by ON never_said (said_by);

ALTER TABLE line ADD COLUMN mailbox TEXT NOT NULL DEFAULT '';

CREATE INDEX line_mailbox ON line (mailbox);

DROP TRIGGER a_job_needs_an_open_desk;

CREATE TRIGGER a_job_needs_an_open_desk BEFORE INSERT ON wallet_lines WHEN NEW.kind = 'hold'
BEGIN
  SELECT CASE
    WHEN desk.stopped = 1 THEN RAISE(ABORT, 'desk:STOPPED')
    WHEN NEW.service = 'Speaking' AND desk.speaking_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.service = 'Listening' AND desk.listening_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.day < desk.day THEN RAISE(ABORT, 'desk:HOUSE_LIMIT')
    WHEN (CASE WHEN desk.day = NEW.day THEN desk.day_total ELSE 0 END) + NEW.amount > desk.day_limit
      AND (
        (CASE WHEN desk.day = NEW.day THEN desk.day_total ELSE 0 END) + NEW.amount > desk.day_limit + desk.day_limit / 10
        OR NOT EXISTS (
          SELECT 1 FROM wallet_lines AS heard
          WHERE heard.account_id = NEW.account_id AND heard.seq > NEW.seq - 200
            AND heard.meter = 'HeardSeconds' AND heard.kind IN ('hold', 'finish') AND heard.at > NEW.at - 1800
        )
      )
      THEN RAISE(ABORT, 'desk:HOUSE_LIMIT')
  END
  FROM desk WHERE id = 1;
  UPDATE desk SET
    day_total = (CASE WHEN day = NEW.day THEN day_total ELSE 0 END) + NEW.amount,
    day = NEW.day
  WHERE id = 1;
END;

ALTER TABLE free_calls ADD COLUMN net_mark TEXT NOT NULL DEFAULT '';
ALTER TABLE free_calls ADD COLUMN guessed INTEGER NOT NULL DEFAULT 0 CHECK (guessed IN (0, 1));
CREATE INDEX free_calls_by_network ON free_calls (day, net_mark);
