import {isAdmin} from './admin.js';
const ttl = 7 * 86400000;
// 発言時刻以前の最新の制御。同時刻なら停止を優先し、制御が無ければ保存中とみなす。
const saving = `coalesce((SELECT action FROM control c WHERE c.gid=room.gid AND c.at<=?
  ORDER BY c.at DESC, c.action='stop' DESC LIMIT 1),'start')='start'`;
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
  if (e.type === 'unsend' && e.unsend?.messageId) return [q(
    `INSERT INTO memory(gid,mid,sent,withdrawn)
     SELECT gid,?,?,1 FROM room WHERE gid=? AND started<?
     ON CONFLICT(gid,mid) DO UPDATE SET withdrawn=1,body=NULL,sender=NULL`,
    e.unsend.messageId,t,g,t)];
  if(e.type !== 'message' || m?.type !== 'text' || !m.id || typeof m.text !== 'string') return [];
  const control = action => q(`INSERT OR IGNORE INTO control(gid,mid,at,action)
    SELECT gid,?,?,? FROM room WHERE gid=? AND started<?`,m.id,t,action,g,t);
  if(m.text.startsWith('/asista ')) {
    // 遅れて届いた停止は、その停止期間に先に保存された発言を取り除く。
    if(m.text === '/asista stop') return [control('stop'), q(
      `DELETE FROM memory WHERE gid=? AND withdrawn=0 AND sent>=?
       AND EXISTS (SELECT 1 FROM control WHERE gid=? AND mid=? AND action='stop')
       AND NOT EXISTS (SELECT 1 FROM control WHERE gid=? AND action='start'
         AND at>? AND at<=memory.sent)`,g,t,g,m.id,g,t)];
    if(m.text === '/asista start')
      return await isAdmin(env,g,source.userId) ? [control('start')] : [];
    if(/^[a-f0-9]{32}$/.test(env.PAIR_CODE || '') && m.text === '/asista '+env.PAIR_CODE && now-t<300000)
      return [q('INSERT OR IGNORE INTO room(id,gid,started) VALUES(1,?,?)',g,t)];
    return [];
  }
  return [q(`INSERT OR IGNORE INTO memory(gid,mid,sent,sender,body)
    SELECT gid,?,?,?,? FROM room WHERE gid=? AND started<? AND stopped IS NULL AND ${saving}`,
    m.id,t,source.userId || null,m.text,g,t,t)];
}
export function purge(db,now) {
  const cut = now-ttl;
  // 期限前の制御は、グループごとに最新の 1 件だけ残す（長期停止の状態を失わないため）。
  return db.batch([
    db.prepare('DELETE FROM memory WHERE sent<=?').bind(cut),
    db.prepare(`DELETE FROM control WHERE at<=? AND EXISTS (SELECT 1 FROM control c
      WHERE c.gid=control.gid AND c.at>control.at AND c.at<=?)`).bind(cut,cut)
  ]);
}
