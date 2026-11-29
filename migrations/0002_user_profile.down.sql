-- HermitCloud Schema 0002 Down Migration

ALTER TABLE users DROP COLUMN display_name;
ALTER TABLE users DROP COLUMN avatar_data;
