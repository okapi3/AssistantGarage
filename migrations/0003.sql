-- v0.2.0 AI 会話解析基盤。既存テーブルは列追加のみで、既存の発言はすべて解析対象外（job=0）にする。
CREATE TABLE IF NOT EXISTS conversations (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 channel TEXT NOT NULL, external_key TEXT NOT NULL,
 mode TEXT NOT NULL DEFAULT 'standard' CHECK(mode IN ('silent','standard','active','paused')),
 ai_enabled INTEGER NOT NULL DEFAULT 0, ai_changed INTEGER NOT NULL DEFAULT 0,
 lease_until INTEGER, lease_token TEXT,
 created INTEGER NOT NULL,
 UNIQUE(channel, external_key)
);
CREATE TABLE IF NOT EXISTS participants (
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 alias TEXT NOT NULL, id_hash TEXT NOT NULL, first_seen INTEGER NOT NULL,
 PRIMARY KEY(conversation_id, alias), UNIQUE(conversation_id, id_hash)
);
CREATE TABLE IF NOT EXISTS principals (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 channel TEXT NOT NULL, id_hash TEXT NOT NULL, label TEXT, created INTEGER NOT NULL,
 UNIQUE(channel, id_hash)
);
CREATE TABLE IF NOT EXISTS principal_conversations (
 principal_id INTEGER NOT NULL REFERENCES principals(id) ON DELETE CASCADE,
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 PRIMARY KEY(principal_id, conversation_id)
);
CREATE TABLE IF NOT EXISTS analysis_jobs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 status TEXT NOT NULL CHECK(status IN ('running','retry','done','failed')),
 attempt INTEGER NOT NULL DEFAULT 1, next_retry_at INTEGER,
 first_sent INTEGER, last_sent INTEGER, msg_count INTEGER NOT NULL DEFAULT 0,
 error_code TEXT, created INTEGER NOT NULL, finished INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_status ON analysis_jobs(status, next_retry_at);
CREATE INDEX IF NOT EXISTS jobs_conversation ON analysis_jobs(conversation_id, status);
CREATE TABLE IF NOT EXISTS analysis_commits (job_id INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS summaries (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 job_id INTEGER NOT NULL, seq INTEGER NOT NULL,
 topic TEXT, situation TEXT, decided TEXT NOT NULL, unresolved TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','superseded','invalidated')),
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 UNIQUE(job_id, seq)
);
CREATE TABLE IF NOT EXISTS tasks (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 job_id INTEGER NOT NULL, key TEXT NOT NULL, title TEXT NOT NULL,
 assignee TEXT, requester TEXT, due_date TEXT, due_text TEXT,
 due_certainty TEXT NOT NULL DEFAULT 'unknown' CHECK(due_certainty IN ('explicit','inferred','unknown')),
 commitment INTEGER NOT NULL DEFAULT 1,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','done','cancelled','invalidated')),
 confidence REAL NOT NULL, needs_confirmation INTEGER NOT NULL DEFAULT 0,
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 UNIQUE(conversation_id, key)
);
CREATE INDEX IF NOT EXISTS tasks_due ON tasks(status, due_date);
CREATE TABLE IF NOT EXISTS task_revisions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
 job_id INTEGER NOT NULL,
 op TEXT NOT NULL CHECK(op IN ('create','update','complete','cancel')),
 diff TEXT, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS facts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 job_id INTEGER NOT NULL, seq INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('schedule','deadline','amount','place','decision','undecided','to_confirm')),
 text TEXT NOT NULL, value TEXT, confidence REAL NOT NULL, needs_confirmation INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','invalidated')),
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 UNIQUE(job_id, seq)
);
CREATE TABLE IF NOT EXISTS balls (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 job_id INTEGER NOT NULL, seq INTEGER NOT NULL,
 holder TEXT, kind TEXT NOT NULL CHECK(kind IN ('reply','work','none','unclear')),
 about TEXT NOT NULL, confidence REAL NOT NULL,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','superseded','invalidated')),
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 UNIQUE(job_id, seq)
);
CREATE TABLE IF NOT EXISTS evidence (
 item_type TEXT NOT NULL CHECK(item_type IN ('summary','task','fact','ball')),
 item_id INTEGER NOT NULL, conversation_id INTEGER NOT NULL,
 mid TEXT NOT NULL, sent INTEGER NOT NULL,
 PRIMARY KEY(item_type, item_id, mid)
);
CREATE INDEX IF NOT EXISTS evidence_message ON evidence(conversation_id, mid);
CREATE TABLE IF NOT EXISTS ai_prices (
 provider TEXT NOT NULL, model TEXT NOT NULL, effective_from INTEGER NOT NULL,
 input REAL NOT NULL, cached_input REAL NOT NULL, cache_write REAL NOT NULL, output REAL NOT NULL,
 PRIMARY KEY(provider, model, effective_from)
);
-- USD / 100 万トークン。OpenAI 公式料金ページ（Standard）2026-12-25 確認。
INSERT OR IGNORE INTO ai_prices VALUES ('openai','gpt-6-luna',1794355200000,0.10,0.01,0.125,0.50);
CREATE TABLE IF NOT EXISTS ai_usage (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 job_id INTEGER, conversation_id INTEGER, provider TEXT NOT NULL, model TEXT NOT NULL,
 input_tokens INTEGER NOT NULL DEFAULT 0, cached_tokens INTEGER NOT NULL DEFAULT 0,
 cache_write_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
 reasoning_tokens INTEGER NOT NULL DEFAULT 0, cost_usd REAL NOT NULL, estimated INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS usage_created ON ai_usage(created);
CREATE TABLE IF NOT EXISTS ai_budget (
 period TEXT PRIMARY KEY, limit_usd REAL NOT NULL,
 reserved_usd REAL NOT NULL DEFAULT 0, spent_usd REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ai_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO ai_settings VALUES ('enabled','0'),('monthly_limit_usd','3'),('daily_limit_usd','0.2');
ALTER TABLE memory ADD COLUMN job INTEGER;
UPDATE memory SET job=0;
CREATE INDEX IF NOT EXISTS memory_job ON memory(job, gid, sent);
INSERT OR IGNORE INTO conversations(channel, external_key, created) SELECT 'line', gid, started FROM room;
