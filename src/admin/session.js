// ダッシュボードのセッション。Cookie の値は保存せず、SHA-256 だけを D1 に置く。
import {clearCookie, cookie, randomToken, setCookie, sha256} from './crypto.js';

export const SESSION_COOKIE = 'asista_session';
export const STATE_COOKIE = 'asista_oauth';
const SESSION_MS = 14 * 86400000;
const STATE_MS = 10 * 60000;

export const isSecure = req => new URL(req.url).protocol === 'https:';

export async function createSession(db, userId, now) {
  const token = randomToken();
  await db.prepare(`INSERT INTO sessions(id_hash,user_id,created,expires,last_seen,revoked) VALUES(?,?,?,?,?,0)`)
    .bind(await sha256(token), userId, now, now + SESSION_MS, now).run();
  return token;
}

export async function readSession(db, req, now) {
  const token = cookie(req, SESSION_COOKIE);
  if (!token || token.length < 20 || token.length > 128) return null;
  const row = await db.prepare(`SELECT s.user_id AS userId, s.expires, u.display_name AS name, u.disabled,
      m.role, m.workspace_id AS workspaceId
    FROM sessions s JOIN users u ON u.id=s.user_id
    JOIN memberships m ON m.user_id=u.id
    WHERE s.id_hash=? AND s.revoked=0`).bind(await sha256(token)).first();
  if (!row || row.disabled || row.expires <= now) return null;
  await db.prepare('UPDATE sessions SET last_seen=? WHERE id_hash=?').bind(now, await sha256(token)).run();
  return {userId: row.userId, name: row.name, role: row.role, workspaceId: row.workspaceId, token};
}

export async function revokeSession(db, req) {
  const token = cookie(req, SESSION_COOKIE);
  if (!token) return;
  await db.prepare('UPDATE sessions SET revoked=1 WHERE id_hash=?').bind(await sha256(token)).run();
}

export function sessionCookie(token, req) {
  return setCookie(SESSION_COOKIE, token, {maxAge: SESSION_MS / 1000, secure: isSecure(req)});
}
export function clearSessionCookie(req) {
  return clearCookie(SESSION_COOKIE, isSecure(req));
}

export async function saveOAuthState(db, {state, nonce, verifier}, now) {
  await db.prepare('DELETE FROM oauth_states WHERE expires<=?').bind(now).run();
  await db.prepare('INSERT INTO oauth_states(state_hash,nonce,code_verifier,created,expires) VALUES(?,?,?,?,?)')
    .bind(await sha256(state), nonce, verifier, now, now + STATE_MS).run();
}

export async function takeOAuthState(db, state, now) {
  if (!state) return null;
  const hash = await sha256(state);
  const row = await db.prepare('SELECT nonce, code_verifier AS verifier, expires FROM oauth_states WHERE state_hash=?').bind(hash).first();
  await db.prepare('DELETE FROM oauth_states WHERE state_hash=?').bind(hash).run();
  if (!row || row.expires <= now) return null;
  return row;
}

export function stateCookie(state, req) {
  return setCookie(STATE_COOKIE, state, {maxAge: STATE_MS / 1000, secure: isSecure(req)});
}
export function clearStateCookie(req) {
  return clearCookie(STATE_COOKIE, isSecure(req));
}

export async function purgeAuth(db, now) {
  await db.batch([
    db.prepare('DELETE FROM oauth_states WHERE expires<=?').bind(now),
    db.prepare('DELETE FROM sessions WHERE expires<=? OR (revoked=1 AND last_seen<=?)').bind(now, now - 86400000)
  ]);
}
