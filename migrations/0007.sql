-- v0.4.0 ダッシュボードのログインと権限。追加のみ。既存の会話・発言・解析結果は変えない。
-- 切り戻し時はテーブルが使われなくなるだけで、v0.3 系のコードはそのまま動く。
CREATE TABLE IF NOT EXISTS workspaces (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 created INTEGER NOT NULL
);
INSERT OR IGNORE INTO workspaces(id, name, created) VALUES (1, 'アシさん', 0);

CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 display_name TEXT,
 created INTEGER NOT NULL,
 disabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS user_identities (
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 provider TEXT NOT NULL CHECK(provider IN ('line')),
 id_hash TEXT NOT NULL,
 created INTEGER NOT NULL,
 PRIMARY KEY(provider, id_hash),
 UNIQUE(user_id, provider)
);
CREATE TABLE IF NOT EXISTS memberships (
 workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role TEXT NOT NULL CHECK(role IN ('owner','admin','member','viewer')),
 PRIMARY KEY(workspace_id, user_id)
);
CREATE TABLE IF NOT EXISTS workspace_conversations (
 workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 PRIMARY KEY(workspace_id, conversation_id)
);
INSERT OR IGNORE INTO workspace_conversations(workspace_id, conversation_id)
 SELECT 1, id FROM conversations;

-- ログイン途中の state。code_verifier と nonce は使い終わったら消す。
CREATE TABLE IF NOT EXISTS oauth_states (
 state_hash TEXT PRIMARY KEY,
 nonce TEXT NOT NULL,
 code_verifier TEXT NOT NULL,
 created INTEGER NOT NULL,
 expires INTEGER NOT NULL
);
-- セッション。Cookie の値そのものは保存せず、ハッシュだけを置く。
CREATE TABLE IF NOT EXISTS sessions (
 id_hash TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created INTEGER NOT NULL,
 expires INTEGER NOT NULL,
 last_seen INTEGER NOT NULL,
 revoked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id, revoked);
CREATE INDEX IF NOT EXISTS oauth_expires ON oauth_states(expires);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires);
