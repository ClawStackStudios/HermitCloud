-- HermitCloud Schema 0004: Per-User Trash Bin Retention Period (30 / 60 / 90 Days)

ALTER TABLE users ADD COLUMN trash_retention_days INTEGER NOT NULL DEFAULT 30 CHECK (trash_retention_days IN (30, 60, 90));
