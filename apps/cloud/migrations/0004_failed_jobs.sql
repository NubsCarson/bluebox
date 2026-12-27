DROP TRIGGER an_ended_job_gives_the_rest_back;

CREATE TRIGGER a_finished_job_gives_the_rest_back AFTER INSERT ON wallet_lines
WHEN NEW.kind = 'finish' AND NEW.unspent > 0
BEGIN
  UPDATE desk SET day_total = MAX(0, day_total - NEW.unspent)
  WHERE id = 1 AND day = NEW.day;
END;
