CREATE TABLE IF NOT EXISTS contributions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting TEXT NOT NULL,
  nonce TEXT NOT NULL,
  topic TEXT NOT NULL,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  created INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0,1)),
  UNIQUE (meeting, nonce)
);
CREATE INDEX IF NOT EXISTS by_meeting ON contributions (meeting, seq);
CREATE INDEX IF NOT EXISTS by_visibility ON contributions (meeting, hidden, seq);

CREATE TABLE IF NOT EXISTS revisions (
  meeting TEXT PRIMARY KEY,
  revision INTEGER NOT NULL
);
