ALTER TABLE cloud_phone_numbers ADD COLUMN next_bill_at INTEGER;
ALTER TABLE cloud_phone_numbers ADD COLUMN grace_until INTEGER;
ALTER TABLE cloud_phone_numbers ADD COLUMN warned_at INTEGER;
ALTER TABLE cloud_phone_numbers ADD COLUMN release_requested_at INTEGER;
CREATE INDEX cloud_phone_numbers_due ON cloud_phone_numbers (next_bill_at) WHERE kind = 'dedicated_bluebox' AND status = 'active';
CREATE INDEX cloud_phone_numbers_releasing ON cloud_phone_numbers (release_requested_at) WHERE kind = 'dedicated_bluebox' AND status = 'pending' AND release_requested_at IS NOT NULL;
CREATE UNIQUE INDEX wallet_lines_cloud_renew_once ON wallet_lines (account_id, project_id) WHERE project_id LIKE 'cloud_number:renew:%' AND kind = 'finish';
ALTER TABLE cloud_calls ADD COLUMN started_at INTEGER;

DROP TRIGGER a_job_needs_an_open_desk;

CREATE TRIGGER a_job_needs_an_open_desk BEFORE INSERT ON wallet_lines WHEN NEW.kind = 'hold'
BEGIN
  SELECT CASE
    WHEN NEW.project_id LIKE 'cloud_call:%' THEN NULL
    WHEN desk.stopped = 1 THEN RAISE(ABORT, 'desk:STOPPED')
    WHEN NEW.project_id LIKE 'cloud_number:new:%' AND desk.calls_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.project_id LIKE 'cloud_number:renew:%' THEN NULL
    WHEN COALESCE(NEW.project_id, '') NOT LIKE 'cloud_number:%' AND NEW.service = 'Speaking' AND desk.speaking_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN COALESCE(NEW.project_id, '') NOT LIKE 'cloud_number:%' AND NEW.service = 'Listening' AND desk.listening_open = 0 THEN RAISE(ABORT, 'desk:NOT_OPEN')
    WHEN NEW.day < desk.day THEN RAISE(ABORT, 'desk:HOUSE_LIMIT')
    WHEN (CASE WHEN desk.day = NEW.day THEN desk.day_total ELSE 0 END) + NEW.amount > desk.day_limit
      AND (
        NEW.project_id LIKE 'cloud_number:%'
        OR (CASE WHEN desk.day = NEW.day THEN desk.day_total ELSE 0 END) + NEW.amount > desk.day_limit + desk.day_limit / 10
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
    day = CASE WHEN NEW.day > day THEN NEW.day ELSE day END
  WHERE id = 1;
END;

DROP TRIGGER cloud_call_reserve_guard;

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
  WHERE COALESCE((SELECT reserved_micros FROM cloud_call_accounts WHERE account_id = NEW.account_id), 0) + NEW.amount_micros > NEW.max_budget_micros;
  SELECT RAISE(ABORT, 'desk:BUSY')
  WHERE COALESCE((SELECT active_inbound + active_outbound FROM cloud_call_accounts WHERE account_id = NEW.account_id), 0) >= 1;
  SELECT RAISE(ABORT, 'desk:HOUSE_BUSY')
  WHERE COALESCE((SELECT SUM(active_inbound + active_outbound) FROM cloud_call_accounts), 0) >= 5;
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

DROP TRIGGER cloud_call_settle_guard;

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
    day_total = MAX(0, day_total - NEW.reserved_micros)
  WHERE id = 1 AND day = NEW.day;
END;
