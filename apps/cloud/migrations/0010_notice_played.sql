ALTER TABLE calls ADD COLUMN notice_played INTEGER NOT NULL DEFAULT 0 CHECK (notice_played IN (0, 1));
