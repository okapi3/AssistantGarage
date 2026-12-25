-- v0.3.0 条件付きの約束。約束の強さと、実行の条件（例: 資料が届いたら）をタスクに足す。
-- 既存のタスクは NULL のまま（従来どおりの扱い）。切り戻し時は列が使われなくなるだけ。
ALTER TABLE tasks ADD COLUMN strength TEXT CHECK(strength IS NULL OR strength IN ('firm','conditional','tentative'));
ALTER TABLE tasks ADD COLUMN trigger_text TEXT;
