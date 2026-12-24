const ttl = 7 * 86400000;
export function statements(db, e, code, now) {
  if (!e || typeof e !== 'object') return [];
  const {source, timestamp:t, message:m} = e;
  if (source?.type !== 'group' || !source.groupId || !Number.isSafeInteger(t) ||
      t < now-ttl || t > now+60000 || e.mode !== 'active') return [];
  const g = source.groupId;
  const q = (sql,...params) => db.prepare(sql).bind(...params);
  if (e.type === 'leave') return [q(
    'UPDATE room SET stopped=? WHERE gid=? AND stopped IS NULL AND started<=?',t,g,t)];
  const active = 'SELECT gid FROM room WHERE gid=? AND started<? AND stopped IS NULL';
  if (e.type === 'unsend' && e.unsend?.messageId) return [q(
    `INSERT INTO memory(gid,mid,sent,withdrawn)
     SELECT gid,?,?,1 FROM room WHERE gid=? AND started<?
     ON CONFLICT(gid,mid) DO UPDATE SET withdrawn=1,body=NULL,sender=NULL`,
    e.unsend.messageId,t,g,t)];
  if(e.type !== 'message' || m?.type !== 'text' || !m.id || typeof m.text !== 'string') return [];
  if(m.text.startsWith('/asista ')) {
    if(m.text === '/asista stop') return [q(
      'UPDATE room SET stopped=? WHERE gid=? AND stopped IS NULL AND started<=?',t,g,t)];
    if(/^[a-f0-9]{32}$/.test(code || '') && m.text === '/asista '+code && now-t<300000)
      return [q('INSERT OR IGNORE INTO room(id,gid,started) VALUES(1,?,?)',g,t)];
    return [];
  }
  return [q(`INSERT OR IGNORE INTO memory(gid,mid,sent,sender,body)
    SELECT gid,?,?,?,? FROM (${active})`,m.id,t,source.userId || null,m.text,g,t)];
}
export function purge(db,now) {
  return db.prepare('DELETE FROM memory WHERE sent<=?').bind(now-ttl).run();
}
