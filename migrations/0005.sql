-- v0.3.0 依頼とタスクの分離。未了承の依頼は requests で返答待ちとして管理し、タスクには段階（stage）を足す。
-- 既存のタスク・ボールは変えない（stage は NULL のまま、ボールは AI 由来）。evidence は種別の制約を広げるため作り直し、行はそのまま移す。
CREATE TABLE IF NOT EXISTS requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 job_id INTEGER NOT NULL, key TEXT NOT NULL, title TEXT NOT NULL,
 requester TEXT, addressee TEXT,
 kind TEXT NOT NULL DEFAULT 'task' CHECK(kind IN ('task','question','confirmation')),
 status TEXT NOT NULL CHECK(status IN ('received','awaiting_reply','accepted','declined','answered','cancelled','invalidated')),
 task_id INTEGER, confidence REAL NOT NULL, needs_confirmation INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 UNIQUE(conversation_id, key)
);
CREATE TABLE IF NOT EXISTS request_revisions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
 job_id INTEGER NOT NULL,
 op TEXT NOT NULL CHECK(op IN ('create','accept','decline','answer','cancel')),
 diff TEXT, created INTEGER NOT NULL
);
ALTER TABLE tasks ADD COLUMN stage TEXT
 CHECK(stage IS NULL OR stage IN ('accepted','in_progress','work_done','awaiting_review','completed','cancelled'));
ALTER TABLE tasks ADD COLUMN request_id INTEGER;
ALTER TABLE balls ADD COLUMN origin TEXT NOT NULL DEFAULT 'ai' CHECK(origin IN ('ai','derived'));
CREATE TABLE evidence_v2 (
 item_type TEXT NOT NULL CHECK(item_type IN ('summary','task','fact','ball','request')),
 item_id INTEGER NOT NULL, conversation_id INTEGER NOT NULL,
 mid TEXT NOT NULL, sent INTEGER NOT NULL,
 PRIMARY KEY(item_type, item_id, mid)
);
INSERT INTO evidence_v2(item_type,item_id,conversation_id,mid,sent) SELECT item_type,item_id,conversation_id,mid,sent FROM evidence;
DROP TABLE evidence;
ALTER TABLE evidence_v2 RENAME TO evidence;
CREATE INDEX IF NOT EXISTS evidence_message ON evidence(conversation_id, mid);
