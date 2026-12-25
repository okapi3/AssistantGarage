// 確定版が無効化されたら、それが置き換えた版を現在値に戻す。同じ対象に有効な確定版が残っていれば戻さない。
export const restoreFacts = (db, now) => [db.prepare(`UPDATE facts SET state='confirmed',superseded_by=NULL,updated=?
  WHERE status='active' AND state='superseded' AND superseded_by IN (SELECT id FROM facts WHERE status='invalidated')
  AND NOT EXISTS (SELECT 1 FROM facts g WHERE g.subject_id=facts.subject_id AND g.status='active' AND g.state='confirmed')`).bind(now)];
