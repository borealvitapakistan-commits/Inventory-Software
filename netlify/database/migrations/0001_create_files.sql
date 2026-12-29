-- The data as files: database.json, logos/<id>.png and attempts/<visitor>.
-- `version` changes with every save, so that a save based on older data is refused.
CREATE TABLE files (
  name TEXT PRIMARY KEY,
  version UUID NOT NULL DEFAULT gen_random_uuid(),
  saved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  data BYTEA NOT NULL
);
