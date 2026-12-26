// 閲覧範囲。ログインしただけでは会話を見せない。ワークスペース所属と、その会話への参加の両方を要求する。
import {hashId} from '../core/privacy.js';

export async function visibleConversationIds(db, env, user) {
  if (!user?.userId || !user.workspaceId || !env.ID_HASH_KEY) return [];
  const ident = await db.prepare(`SELECT id_hash FROM user_identities WHERE user_id=? AND provider='line'`).bind(user.userId).first();
  if (!ident) return [];
  const member = await db.prepare('SELECT 1 FROM memberships WHERE workspace_id=? AND user_id=?').bind(user.workspaceId, user.userId).first();
  if (!member) return [];
  const {results: convs} = await db.prepare(`SELECT c.id, c.external_key AS gid FROM conversations c
    JOIN workspace_conversations w ON w.conversation_id=c.id AND w.workspace_id=?`).bind(user.workspaceId).all();
  const ids = [];
  for (const c of convs) {
    const part = await db.prepare('SELECT 1 FROM participants WHERE conversation_id=? AND id_hash=?').bind(c.id, ident.id_hash).first();
    if (part) { ids.push(c.id); continue; }
    // 解析前は participants が空なので、保存済みの発言の送信者ハッシュでも参加を確かめる。
    const {results: senders} = await db.prepare('SELECT DISTINCT sender FROM memory WHERE gid=? AND sender IS NOT NULL').bind(c.gid).all();
    for (const row of senders) {
      if (await hashId(env.ID_HASH_KEY, 'line', row.sender) === ident.id_hash) { ids.push(c.id); break; }
    }
  }
  return ids;
}

export async function conversationAlias(db, env, conversationId, user) {
  const ident = await db.prepare(`SELECT id_hash FROM user_identities WHERE user_id=? AND provider='line'`).bind(user.userId).first();
  if (!ident) return null;
  const row = await db.prepare('SELECT alias FROM participants WHERE conversation_id=? AND id_hash=?').bind(conversationId, ident.id_hash).first();
  return row?.alias ?? null;
}
