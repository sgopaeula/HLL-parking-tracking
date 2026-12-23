-- HLL Parking database schema (Postgres). Safe to run more than once.

CREATE TABLE IF NOT EXISTS cars (
  id         SERIAL PRIMARY KEY,
  first_name TEXT NOT NULL,
  plate      TEXT NOT NULL,           -- normalized: uppercase, no spaces or dashes
  color      TEXT NOT NULL,
  phone      TEXT NOT NULL,           -- 8 digits
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at TIMESTAMPTZ,             -- NULL while the entry is active (soft removal)
  consented_at TIMESTAMPTZ            -- when the owner agreed to the PDPA notice
);

-- Databases created before consent tracking: add the column (the app also does this automatically).
ALTER TABLE cars ADD COLUMN IF NOT EXISTS consented_at TIMESTAMPTZ;

-- One active entry per plate; a removed plate can be registered again.
CREATE UNIQUE INDEX IF NOT EXISTS cars_active_plate_idx ON cars (plate) WHERE removed_at IS NULL;

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
