const day = 86400000;
const ttl = 7 * day;
const items = [['summary','summaries'],['task','tasks'],['fact','facts'],['ball','balls']];
const open = {summaries:'active', tasks:'open', facts:'active', balls:'active'};
export function purge(db,now,full=true) {
  const cut = now-ttl;
  const q = (sql,...p) => db.prepare(sql).bind(...p);
  const base = [
    q('DELETE FROM memory WHERE sent<=?',cut),
    // 期限前の制御は、グループごとに最新の 1 件だけ残す（長期停止の状態を失わないため）。
    q(`DELETE FROM control WHERE at<=? AND EXISTS (SELECT 1 FROM control c
      WHERE c.gid=control.gid AND c.at>control.at AND c.at<=?)`,cut,cut)];
  if (!full) return db.batch(base);
  return db.batch([...base,
    // 解析結果: 有効なものは最終更新から 90 日、終了・無効・置換済みは 30 日。最新の要約は残す。
    ...items.map(([,table]) => table === 'summaries'
      ? q(`DELETE FROM summaries WHERE status!='active' AND updated<=?`,now-30*day)
      : q(`DELETE FROM ${table} WHERE (status=? AND updated<=?) OR (status!=? AND updated<=?)`,
          open[table],now-90*day,open[table],now-30*day)),
    // 依頼: 未対応・引き受け済みは 90 日、断り・回答済み・取消・無効は 30 日。
    q(`DELETE FROM requests WHERE (status IN ('received','awaiting_reply','accepted') AND updated<=?)
      OR (status NOT IN ('received','awaiting_reply','accepted') AND updated<=?)`,now-90*day,now-30*day),
    q(`DELETE FROM evidence WHERE item_type='request' AND NOT EXISTS (SELECT 1 FROM requests WHERE id=evidence.item_id)`),
    ...items.map(([type,table]) => q(
      `DELETE FROM evidence WHERE item_type=? AND NOT EXISTS (SELECT 1 FROM ${table} WHERE id=evidence.item_id)`,type)),
    q(`DELETE FROM fact_subjects WHERE updated<=? AND NOT EXISTS (SELECT 1 FROM facts WHERE subject_id=fact_subjects.id)`,now-30*day),
    q(`DELETE FROM analysis_commits WHERE job_id IN (SELECT id FROM analysis_jobs WHERE status IN ('done','failed') AND created<=?)`,now-30*day),
    q(`DELETE FROM analysis_jobs WHERE status IN ('done','failed') AND created<=?`,now-30*day),
    q('DELETE FROM ai_usage WHERE created<=?',now-400*day)
  ]);
}
