// LINE Login v2.1（Authorization Code + PKCE S256）。ID トークンは LINE の検証 API で確かめる。
// ユーザー ID・トークン・表示名はログに出さない。
import {isAdmin} from '../core/admin.js';
import {hashId} from '../core/privacy.js';
import {cookie, pkceChallenge, randomToken, timingSafeEqual} from './crypto.js';
import {clearStateCookie, createSession, saveOAuthState, sessionCookie, STATE_COOKIE, stateCookie, takeOAuthState} from './session.js';

const AUTH = 'https://access.line.me/oauth2/v2.1/authorize';
const TOKEN = 'https://api.line.me/oauth2/v2.1/token';
const VERIFY = 'https://api.line.me/oauth2/v2.1/verify';

export const loginReady = env => !!(env.LINE_LOGIN_CHANNEL_ID && env.LINE_LOGIN_CHANNEL_SECRET && env.ID_HASH_KEY && env.ADMIN_USER_IDS);

const redirectUri = req => new URL('/admin/auth/callback', req.url).href;
const fail = (status, req) => new Response(null, {status, headers: {'cache-control': 'no-store', 'set-cookie': clearStateCookie(req)}});

export async function startLogin(req, env, now) {
  if (!loginReady(env)) return new Response('ログインの準備ができていません', {status: 503, headers: {'cache-control': 'no-store'}});
  const state = randomToken(24), nonce = randomToken(24), verifier = randomToken(48);
  await saveOAuthState(env.DB, {state, nonce, verifier}, now);
  const q = new URLSearchParams({
    response_type: 'code', client_id: env.LINE_LOGIN_CHANNEL_ID, redirect_uri: redirectUri(req),
    state, scope: 'openid profile', nonce, code_challenge: await pkceChallenge(verifier),
    code_challenge_method: 'S256', bot_prompt: 'normal', ui_locales: 'ja'
  });
  return new Response(null, {status: 302, headers: {location: `${AUTH}?${q}`, 'cache-control': 'no-store', 'set-cookie': stateCookie(state, req)}});
}

export async function finishLogin(req, env, now, fetchImpl = fetch) {
  if (!loginReady(env)) return fail(503, req);
  const url = new URL(req.url);
  if (url.searchParams.get('error')) return fail(401, req);
  const state = url.searchParams.get('state'), code = url.searchParams.get('code');
  const cookieState = cookie(req, STATE_COOKIE);
  if (!state || !code || !cookieState || !timingSafeEqual(state, cookieState)) return fail(401, req);
  const saved = await takeOAuthState(env.DB, state, now);
  if (!saved) return fail(401, req);

  let tokens, claims;
  try {
    const tokenRes = await fetchImpl(TOKEN, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({grant_type: 'authorization_code', code, redirect_uri: redirectUri(req),
        client_id: env.LINE_LOGIN_CHANNEL_ID, client_secret: env.LINE_LOGIN_CHANNEL_SECRET, code_verifier: saved.verifier})});
    if (!tokenRes.ok) return fail(401, req);
    tokens = await tokenRes.json();
    if (!tokens?.id_token) return fail(401, req);
    const verifyRes = await fetchImpl(VERIFY, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({id_token: tokens.id_token, client_id: env.LINE_LOGIN_CHANNEL_ID, nonce: saved.nonce})});
    if (!verifyRes.ok) return fail(401, req);
    claims = await verifyRes.json();
  } catch { return fail(401, req); }
  if (claims.iss !== 'https://access.line.me' || String(claims.aud) !== String(env.LINE_LOGIN_CHANNEL_ID)) return fail(401, req);
  if (!claims.nonce || !timingSafeEqual(claims.nonce, saved.nonce)) return fail(401, req);
  if (!claims.sub || typeof claims.sub !== 'string') return fail(401, req);
  if (claims.exp && claims.exp * 1000 <= now) return fail(401, req);

  // 管理者として登録済みの LINE ユーザーだけを通す。最初のログインを自動で管理者にはしない。
  if (!await isAdmin(env, null, claims.sub)) return fail(403, req);

  const user = await ensureOwner(env, claims.sub, typeof claims.name === 'string' ? claims.name.slice(0, 40) : null, now);
  if (!user) return fail(403, req);
  const token = await createSession(env.DB, user.id, now);
  const headers = new Headers({location: new URL('/admin/', req.url).href, 'cache-control': 'no-store'});
  headers.append('set-cookie', sessionCookie(token, req));
  headers.append('set-cookie', clearStateCookie(req));
  return new Response(null, {status: 302, headers});
}

// 許可済みの管理者だけが users / memberships に載る。会話の閲覧は別途、参加者かどうかで決める。
async function ensureOwner(env, lineUserId, displayName, now) {
  const idHash = await hashId(env.ID_HASH_KEY, 'line', lineUserId);
  const existing = await env.DB.prepare(`SELECT u.id, u.disabled FROM user_identities i JOIN users u ON u.id=i.user_id
    WHERE i.provider='line' AND i.id_hash=?`).bind(idHash).first();
  if (existing) {
    if (existing.disabled) return null;
    if (displayName) await env.DB.prepare('UPDATE users SET display_name=? WHERE id=? AND (display_name IS NULL OR display_name="")').bind(displayName, existing.id).run();
    await env.DB.prepare(`INSERT OR IGNORE INTO memberships(workspace_id,user_id,role) VALUES(1,?,'owner')`).bind(existing.id).run();
    return existing;
  }
  const inserted = await env.DB.prepare('INSERT INTO users(display_name,created,disabled) VALUES(?,?,0)').bind(displayName, now).run();
  const id = inserted.meta.last_row_id;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO user_identities(user_id,provider,id_hash,created) VALUES(?,'line',?,?)`).bind(id, idHash, now),
    env.DB.prepare(`INSERT INTO memberships(workspace_id,user_id,role) VALUES(1,?,'owner')`).bind(id)
  ]);
  return {id, disabled: 0};
}
