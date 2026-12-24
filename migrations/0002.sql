CREATE TABLE IF NOT EXISTS control (
 gid TEXT NOT NULL, mid TEXT NOT NULL, at INTEGER NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('stop','start')),
 PRIMARY KEY(gid,mid), FOREIGN KEY(gid) REFERENCES room(gid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS control_at ON control(gid,at);
