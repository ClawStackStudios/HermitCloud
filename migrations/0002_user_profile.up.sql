-- HermitCloud Schema 0002: Optional Owner Display Name & Avatar Data URL

ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN avatar_data TEXT NOT NULL DEFAULT '';
