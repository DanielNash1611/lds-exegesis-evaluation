BEGIN;

-- Run as a migration owner. Deploy runtime credentials with only the DML
-- permissions each service needs. Do not grant these tables to PUBLIC.
CREATE SCHEMA IF NOT EXISTS scripture_reader;
REVOKE ALL ON SCHEMA scripture_reader FROM PUBLIC;

CREATE TABLE IF NOT EXISTS scripture_reader.bookmarks (
  owner_key char(64) PRIMARY KEY CHECK (owner_key ~ '^[0-9a-f]{64}$'),
  work text CHECK (work IN ('bom', 'dc', 'dc1833', 'pearl', 'bible')),
  reference text CHECK (char_length(reference) BETWEEN 1 AND 72),
  revision int NOT NULL DEFAULT 0 CHECK (revision >= 0),
  updated_at timestamptz,
  link_epoch int NOT NULL DEFAULT 0 CHECK (link_epoch >= 0),
  pairing_hash char(64) UNIQUE CHECK (pairing_hash ~ '^[0-9a-f]{64}$'),
  pairing_expires_at timestamptz,
  CHECK ((work IS NULL) = (reference IS NULL)),
  CHECK ((work IS NULL) = (updated_at IS NULL)),
  CHECK ((work IS NULL) = (revision = 0)),
  CHECK ((pairing_hash IS NULL) = (pairing_expires_at IS NULL))
);

CREATE TABLE IF NOT EXISTS scripture_reader.bookmark_links (
  token_hash char(64) PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  owner_key char(64) NOT NULL REFERENCES scripture_reader.bookmarks(owner_key) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  link_epoch int NOT NULL CHECK (link_epoch >= 0)
);
CREATE INDEX IF NOT EXISTS scripture_bookmark_links_owner
  ON scripture_reader.bookmark_links(owner_key);

REVOKE ALL ON ALL TABLES IN SCHEMA scripture_reader FROM PUBLIC;
COMMIT;
