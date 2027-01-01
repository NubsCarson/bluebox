ALTER TABLE desk ADD COLUMN calls_open INTEGER NOT NULL DEFAULT 0 CHECK (calls_open IN (0, 1));

CREATE TABLE cloud_call_accounts (
  account_id TEXT PRIMARY KEY REFERENCES accounts (id),
  reserved_micros INTEGER NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
  spent_micros INTEGER NOT NULL DEFAULT 0 CHECK (spent_micros >= 0),
  active_inbound INTEGER NOT NULL DEFAULT 0 CHECK (active_inbound >= 0),
  active_outbound INTEGER NOT NULL DEFAULT 0 CHECK (active_outbound >= 0)
) WITHOUT ROWID;

CREATE TABLE cloud_phone_numbers (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  e164 TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('verified_caller_id', 'dedicated_bluebox')),
  carrier TEXT NOT NULL CHECK (carrier IN ('telnyx', 'twilio')),
  carrier_number_id TEXT,
  monthly_cents INTEGER NOT NULL DEFAULT 0 CHECK (monthly_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'released')),
  inbound_enabled INTEGER NOT NULL DEFAULT 0 CHECK (inbound_enabled IN (0, 1)),
  outbound_enabled INTEGER NOT NULL DEFAULT 1 CHECK (outbound_enabled IN (0, 1)),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  verified_at INTEGER,
  created_at INTEGER NOT NULL,
  released_at INTEGER
) WITHOUT ROWID;

CREATE UNIQUE INDEX cloud_dedicated_number_active ON cloud_phone_numbers (e164) WHERE kind = 'dedicated_bluebox' AND status = 'active';
CREATE UNIQUE INDEX cloud_account_number_active ON cloud_phone_numbers (account_id, e164, kind) WHERE status IN ('pending', 'active');
CREATE INDEX cloud_phone_numbers_by_account ON cloud_phone_numbers (account_id, status);
CREATE INDEX cloud_phone_numbers_by_e164 ON cloud_phone_numbers (e164, status);

CREATE TABLE cloud_number_verifications (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  e164 TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('sms', 'voice')),
  code_hash TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0 CHECK (tries BETWEEN 0 AND 5),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  verified_at INTEGER
) WITHOUT ROWID;

CREATE INDEX cloud_number_verifications_by_account ON cloud_number_verifications (account_id, e164, created_at);

CREATE TABLE cloud_calls (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts (id),
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  carrier TEXT NOT NULL CHECK (carrier IN ('telnyx', 'twilio')),
  from_number TEXT NOT NULL,
  to_number TEXT NOT NULL,
  caller_name TEXT NOT NULL DEFAULT '',
  task TEXT NOT NULL DEFAULT '',
  voice TEXT NOT NULL DEFAULT 'ready',
  status TEXT NOT NULL CHECK (status IN ('starting', 'ringing', 'talking', 'done', 'failed')),
  secret_hash TEXT NOT NULL,
  carrier_call_id TEXT,
  reserved_micros INTEGER NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
  charged_micros INTEGER NOT NULL DEFAULT 0 CHECK (charged_micros >= 0),
  seconds INTEGER NOT NULL DEFAULT 0 CHECK (seconds >= 0),
  max_seconds INTEGER NOT NULL DEFAULT 600 CHECK (max_seconds > 0),
  day INTEGER NOT NULL CHECK (day >= 0),
  broke INTEGER NOT NULL DEFAULT 0 CHECK (broke IN (0, 1)),
  ending INTEGER NOT NULL DEFAULT 0 CHECK (ending IN (0, 1)),
  result TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  ended_at INTEGER
) WITHOUT ROWID;

CREATE INDEX cloud_calls_by_account ON cloud_calls (account_id, created_at);
CREATE INDEX cloud_calls_running ON cloud_calls (account_id, direction) WHERE status IN ('starting', 'ringing', 'talking');
CREATE INDEX cloud_calls_by_carrier_id ON cloud_calls (carrier_call_id) WHERE carrier_call_id IS NOT NULL;

CREATE TABLE cloud_call_turns (
  call_id TEXT NOT NULL REFERENCES cloud_calls (id),
  turn INTEGER NOT NULL CHECK (turn >= 0),
  who TEXT NOT NULL CHECK (who IN ('bluebox', 'them', 'dtmf')),
  words TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (call_id, turn)
) WITHOUT ROWID;

CREATE TABLE cloud_call_ledger (
  call_id TEXT NOT NULL REFERENCES cloud_calls (id),
  account_id TEXT NOT NULL REFERENCES accounts (id),
  kind TEXT NOT NULL CHECK (kind IN ('reserve', 'settle', 'rollback')),
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  amount_micros INTEGER NOT NULL CHECK (amount_micros >= 0),
  reserved_micros INTEGER NOT NULL CHECK (reserved_micros >= 0),
  max_budget_micros INTEGER NOT NULL CHECK (max_budget_micros >= 0),
  day INTEGER NOT NULL CHECK (day >= 0),
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (call_id, kind),
  CHECK (kind <> 'reserve' OR (amount_micros = reserved_micros AND amount_micros > 0)),
  CHECK (kind <> 'settle' OR amount_micros <= reserved_micros),
  CHECK (kind <> 'rollback' OR amount_micros = 0)
) WITHOUT ROWID;

CREATE UNIQUE INDEX cloud_call_settles_once ON cloud_call_ledger (call_id) WHERE kind IN ('settle', 'rollback');
CREATE INDEX cloud_call_ledger_by_account ON cloud_call_ledger (account_id, created_at);

CREATE TRIGGER cloud_call_reserve_guard BEFORE INSERT ON cloud_call_ledger WHEN NEW.kind = 'reserve'
BEGIN
  SELECT CASE
    WHEN desk.stopped = 1 THEN RAISE(ABORT, 'desk:STOPPED')
    WHEN desk.calls_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.day < desk.day THEN RAISE(ABORT, 'desk:HOUSE_LIMIT')
    WHEN (CASE WHEN desk.day = NEW.day THEN desk.day_total ELSE 0 END) + NEW.amount_micros > desk.day_limit
      THEN RAISE(ABORT, 'desk:HOUSE_LIMIT')
  END
  FROM desk WHERE id = 1;
  SELECT RAISE(ABORT, 'desk:STOPPED')
  WHERE EXISTS (SELECT 1 FROM wallets WHERE account_id = NEW.account_id AND json_extract(state, '$.stopped') = 1);
  SELECT RAISE(ABORT, 'desk:FROZEN')
  WHERE EXISTS (SELECT 1 FROM wallets WHERE account_id = NEW.account_id AND json_extract(state, '$.frozen') = 1);
  SELECT RAISE(ABORT, 'desk:NO_MONEY')
  WHERE COALESCE((SELECT reserved_micros + spent_micros FROM cloud_call_accounts WHERE account_id = NEW.account_id), 0) + NEW.amount_micros > NEW.max_budget_micros;
  SELECT RAISE(ABORT, 'desk:BUSY')
  WHERE NEW.direction = 'inbound' AND COALESCE((SELECT active_inbound FROM cloud_call_accounts WHERE account_id = NEW.account_id), 0) >= 25;
  SELECT RAISE(ABORT, 'desk:BUSY')
  WHERE NEW.direction = 'outbound' AND COALESCE((SELECT active_outbound FROM cloud_call_accounts WHERE account_id = NEW.account_id), 0) >= 25;
  UPDATE desk SET
    day_total = (CASE WHEN day = NEW.day THEN day_total ELSE 0 END) + NEW.amount_micros,
    day = NEW.day
  WHERE id = 1;
  UPDATE cloud_call_accounts SET
    reserved_micros = reserved_micros + NEW.amount_micros,
    active_inbound = active_inbound + (CASE WHEN NEW.direction = 'inbound' THEN 1 ELSE 0 END),
    active_outbound = active_outbound + (CASE WHEN NEW.direction = 'outbound' THEN 1 ELSE 0 END)
  WHERE account_id = NEW.account_id;
END;

CREATE TRIGGER cloud_call_settle_guard BEFORE INSERT ON cloud_call_ledger WHEN NEW.kind = 'settle'
BEGIN
  SELECT RAISE(ABORT, 'desk:NOT_FOUND')
  WHERE NOT EXISTS (SELECT 1 FROM cloud_call_ledger WHERE call_id = NEW.call_id AND kind = 'reserve');
  SELECT RAISE(ABORT, 'desk:ALREADY_SETTLED')
  WHERE EXISTS (SELECT 1 FROM cloud_call_ledger WHERE call_id = NEW.call_id AND kind IN ('settle', 'rollback'));
  SELECT RAISE(ABORT, 'desk:CALL_BROKE')
  WHERE EXISTS (SELECT 1 FROM cloud_calls WHERE id = NEW.call_id AND broke = 1) AND NEW.amount_micros > 0;
  UPDATE cloud_call_accounts SET
    reserved_micros = MAX(0, reserved_micros - NEW.reserved_micros),
    spent_micros = spent_micros + NEW.amount_micros,
    active_inbound = MAX(0, active_inbound - (CASE WHEN NEW.direction = 'inbound' THEN 1 ELSE 0 END)),
    active_outbound = MAX(0, active_outbound - (CASE WHEN NEW.direction = 'outbound' THEN 1 ELSE 0 END))
  WHERE account_id = NEW.account_id;
  UPDATE desk SET
    day_total = MAX(0, day_total - MAX(0, NEW.reserved_micros - NEW.amount_micros))
  WHERE id = 1 AND day = NEW.day;
END;

CREATE TRIGGER cloud_call_rollback_guard BEFORE INSERT ON cloud_call_ledger WHEN NEW.kind = 'rollback'
BEGIN
  SELECT RAISE(ABORT, 'desk:NOT_FOUND')
  WHERE NOT EXISTS (SELECT 1 FROM cloud_call_ledger WHERE call_id = NEW.call_id AND kind = 'reserve');
  SELECT RAISE(ABORT, 'desk:ALREADY_SETTLED')
  WHERE EXISTS (SELECT 1 FROM cloud_call_ledger WHERE call_id = NEW.call_id AND kind IN ('settle', 'rollback'));
  UPDATE cloud_call_accounts SET
    reserved_micros = MAX(0, reserved_micros - NEW.reserved_micros),
    active_inbound = MAX(0, active_inbound - (CASE WHEN NEW.direction = 'inbound' THEN 1 ELSE 0 END)),
    active_outbound = MAX(0, active_outbound - (CASE WHEN NEW.direction = 'outbound' THEN 1 ELSE 0 END))
  WHERE account_id = NEW.account_id;
  UPDATE desk SET
    day_total = MAX(0, day_total - NEW.reserved_micros)
  WHERE id = 1 AND day = NEW.day;
END;

CREATE TABLE cloud_call_rate_limits (
  scope TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 1 CHECK (count > 0),
  PRIMARY KEY (scope, key_hash, window_start)
) WITHOUT ROWID;

CREATE TABLE cloud_call_unique_targets (
  caller_hash TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  target_hash TEXT NOT NULL,
  PRIMARY KEY (caller_hash, window_start, target_hash)
) WITHOUT ROWID;

CREATE INDEX cloud_call_unique_targets_by_window ON cloud_call_unique_targets (caller_hash, window_start);
