import {isAdmin} from '../../core/admin.js';
import {restoreFacts} from '../../core/facts.js';
const ttl = 7 * 86400000;
// 発言時刻以前の最新の制御。同時刻なら停止を優先し、制御が無ければ保存中とみなす。
const saving = `coalesce((SELECT action FROM control c WHERE c.gid=room.gid AND c.at<=?
  ORDER BY c.at DESC, c.action='stop' DESC LIMIT 1),'start')='start'`;
const conversation = `(SELECT id FROM conversations WHERE channel='line' AND external_key=?)`;
// AI 解析が有効な会話の発言だけを未解析（NULL）で保存し、それ以外は解析対象外（0）にする。
const pending = `CASE WHEN EXISTS (SELECT 1 FROM conversations WHERE channel='line' AND external_key=?
  AND ai_enabled=1 AND mode!='paused' AND ai_changed<=?) THEN NULL ELSE 0 END`;
const analyzed = [['task','tasks'],['fact','facts'],['ball','balls'],['summary','summaries'],['request','requests']];

export async function statements(env, e, now) {
  if (!e || typeof e !== 'object') return [];
  const db = env.DB;
  const {source, timestamp:t, message:m} = e;
  if (source?.type !== 'group' || !source.groupId || !Number.isSafeInteger(t) ||
      t < now-ttl || t > now+60000 || e.mode !== 'active') return [];
  const g = source.groupId;
  const q = (sql,...params) => db.prepare(sql).bind(...params);
  if (e.type === 'leave') return [q(
    'UPDATE room SET stopped=? WHERE gid=? AND stopped IS NULL AND started<=?',t,g,t)];
  if (e.type === 'unsend' && e.unsend?.messageId) {
    const id = e.unsend.messageId;
    return [q(
      `INSERT INTO memory(gid,mid,sent,withdrawn,job)
       SELECT gid,?,?,1,0 FROM room WHERE gid=? AND started<?
       ON CONFLICT(gid,mid) DO UPDATE SET withdrawn=1,body=NULL,sender=NULL`,id,t,g,t),
      // 取消された発言を根拠にした解析結果は無効化し、残りの根拠の発言を再解析に回す。
      ...analyzed.map(([type,table]) => q(
        `UPDATE memory SET job=NULL WHERE gid=? AND withdrawn=0 AND job>0 AND mid IN (
           SELECT e2.mid FROM evidence e1
           JOIN ${table} x ON x.id=e1.item_id AND x.status!='invalidated'
           JOIN evidence e2 ON e2.item_type=e1.item_type AND e2.item_id=e1.item_id
           WHERE e1.item_type=? AND e1.conversation_id=${conversation} AND e1.mid=?)`,g,type,g,id)),
      ...analyzed.map(([type,table]) => q(
        `UPDATE ${table} SET status='invalidated',updated=? WHERE status!='invalidated' AND id IN (
           SELECT item_id FROM evidence WHERE item_type=? AND conversation_id=${conversation} AND mid=?)`,
        now,type,g,id)),
      ...restoreFacts(db,now)];
  }
  if(e.type !== 'message' || m?.type !== 'text' || !m.id || typeof m.text !== 'string') return [];
  const control = action => q(`INSERT OR IGNORE INTO control(gid,mid,at,action)
    SELECT gid,?,?,? FROM room WHERE gid=? AND started<?`,m.id,t,action,g,t);
  // 再配信で古い切り替えが後から届いても巻き戻らないよう、発言時刻が新しいときだけ反映する。
  const ai = on => q(`UPDATE conversations SET ai_enabled=?,ai_changed=? WHERE channel='line' AND external_key=?
    AND (ai_changed<? OR (ai_changed=? AND ?=0))`,on,t,g,t,t,on);
  // 停止したら再試行待ちの解析ジョブを取り消し、その発言も後から送らない。
  const cancel = () => [
    q(`UPDATE memory SET job=0 WHERE gid=? AND job IN (SELECT id FROM analysis_jobs
       WHERE status='retry' AND conversation_id=${conversation})`,g,g),
    q(`UPDATE analysis_jobs SET status='failed',error_code='stopped',finished=?
       WHERE status='retry' AND conversation_id=${conversation}`,now,g)];
  if(m.text.startsWith('/asista ')) {
    // 遅れて届いた停止は、その停止期間に先に保存された発言を取り除く。
    if(m.text === '/asista stop') return [control('stop'), q(
      `DELETE FROM memory WHERE gid=? AND withdrawn=0 AND sent>=?
       AND EXISTS (SELECT 1 FROM control WHERE gid=? AND mid=? AND action='stop')
       AND NOT EXISTS (SELECT 1 FROM control WHERE gid=? AND action='start'
         AND at>? AND at<=memory.sent)`,g,t,g,m.id,g,t), ...cancel()];
    if(m.text === '/asista start')
      return await isAdmin(env,g,source.userId) ? [control('start')] : [];
    if(m.text === '/asista ai off') return [ai(0), ...cancel()];
    if(m.text === '/asista ai on')
      return await isAdmin(env,g,source.userId) ? [ai(1)] : [];
    if(/^[a-f0-9]{32}$/.test(env.PAIR_CODE || '') && m.text === '/asista '+env.PAIR_CODE && now-t<300000)
      return [q('INSERT OR IGNORE INTO room(id,gid,started) VALUES(1,?,?)',g,t),
        q(`INSERT OR IGNORE INTO conversations(channel,external_key,created)
          SELECT 'line',gid,started FROM room WHERE gid=?`,g),
        q(`INSERT OR IGNORE INTO workspace_conversations(workspace_id,conversation_id)
          SELECT 1, id FROM conversations WHERE channel='line' AND external_key=?`,g)];
    return [];
  }
  return [q(`INSERT OR IGNORE INTO memory(gid,mid,sent,sender,body,job)
    SELECT gid,?,?,?,?,${pending} FROM room WHERE gid=? AND started<? AND stopped IS NULL AND ${saving}`,
    m.id,t,source.userId || null,m.text,g,t,g,t,t)];
}
