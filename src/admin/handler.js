// 本番 Worker の /admin。認証と会話単位の権限が通るまで実データは返さない。デモ Worker とは独立。
import {handleApi} from './api.js';
import {loadDashboard} from './load.js';
import {finishLogin, loginReady, startLogin} from './line-login.js';
import {visibleConversationIds} from './scope.js';
import {clearSessionCookie, readSession, revokeSession} from './session.js';

const SECURITY = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer'
};
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {status,
  headers: {'content-type': 'application/json; charset=utf-8', ...SECURITY, ...extra}});

const sameOrigin = req => {
  const origin = req.headers.get('origin');
  return origin && origin === new URL(req.url).origin;
};

export async function handleAdmin(req, env) {
  const url = new URL(req.url);
  const now = Date.now();
  if (url.pathname === '/admin') return Response.redirect(new URL('/admin/', url), 302);

  if (url.pathname === '/admin/auth/login' && req.method === 'GET') return startLogin(req, env, now);
  if (url.pathname === '/admin/auth/callback' && req.method === 'GET') return finishLogin(req, env, now);
  if (url.pathname === '/admin/auth/logout' && req.method === 'POST') {
    if (!sameOrigin(req)) return json({error: 'forbidden'}, 403);
    if (env.DB) await revokeSession(env.DB, req);
    return json({ok: true}, 200, {'set-cookie': clearSessionCookie(req)});
  }
  if (url.pathname === '/admin/api/session' && req.method === 'GET') {
    if (!env.DB) return json({authenticated: false, login: false});
    const user = await readSession(env.DB, req, now);
    return json({authenticated: !!user, login: loginReady(env), demo: false});
  }

  if (url.pathname.startsWith('/admin/api/')) {
    if (req.method !== 'GET') return json({error: 'method_not_allowed'}, 405);
    if (!env.DB) return json({error: 'unavailable'}, 503);
    const user = await readSession(env.DB, req, now);
    if (!user) return json({error: 'unauthorized'}, 401);
    const ids = await visibleConversationIds(env.DB, env, user);
    return handleApi(req, {now, demo: false, load: () => loadDashboard(env.DB, env, user, ids, now)});
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && env.ASSETS) return env.ASSETS.fetch(req);
  return new Response(null, {status: 404, headers: SECURITY});
}
