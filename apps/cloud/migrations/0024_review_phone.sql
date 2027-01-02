ALTER TABLE desk ADD COLUMN phone_sign_in_open INTEGER NOT NULL DEFAULT 0 CHECK (phone_sign_in_open IN (0, 1));
