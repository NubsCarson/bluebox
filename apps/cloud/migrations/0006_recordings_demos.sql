ALTER TABLE calls ADD COLUMN recording_id TEXT;

CREATE TABLE voice_demos (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  made_at INTEGER NOT NULL,
  answers INTEGER NOT NULL DEFAULT 0 CHECK (answers >= 0),
  said TEXT NOT NULL DEFAULT ''
) WITHOUT ROWID;

CREATE INDEX voice_demos_by_age ON voice_demos (made_at);
