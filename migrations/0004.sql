-- v0.3.0 事実の版管理。追加のみで、既存の事実は「対象なしの確定版」として値を変えずに残す。
-- 切り戻し時は列とテーブルが使われなくなるだけで、v0.2 系のコードはそのまま動く。
CREATE TABLE IF NOT EXISTS fact_subjects (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 key TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL,
 created INTEGER NOT NULL, updated INTEGER NOT NULL,
 UNIQUE(conversation_id, key)
);
ALTER TABLE facts ADD COLUMN subject_id INTEGER;
ALTER TABLE facts ADD COLUMN state TEXT NOT NULL DEFAULT 'confirmed'
 CHECK(state IN ('proposed','confirmed','superseded','rejected','withdrawn'));
ALTER TABLE facts ADD COLUMN superseded_by INTEGER;
CREATE INDEX IF NOT EXISTS facts_subject ON facts(subject_id, state);
