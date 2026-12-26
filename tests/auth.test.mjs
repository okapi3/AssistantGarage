import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../local.mjs';
import worker from '../src/worker.js';
import {hashId} from '../src/core/privacy.js';
import {fixClock, NOW} from './helpers.mjs';
fixClock();

const ADMIN = 'U' + 'a'.repeat(32);
const OTHER = 'U' + 'b'.repeat(32);
const loginEnv = env => Object.assign(env, {
  ADMIN_USER_IDS: ADMIN, LINE_LOGIN_CHANNEL_ID: '1234567890', LINE_LOGIN_CHANNEL_SECRET: 'login-secret'
});

function cookieOf(res, name) {
  const all = res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie')].filter(Boolean);
  for (const c of all) {
    const m = String(c).match(new RegExp(`(?:^|,\\s*)${name}=([^;]*)`));
    if (m) return decodeURIComponent(m[1]);
  }
  // Headers.getSetCookie が無い環境
  const raw = res.headers.get('set-cookie') ?? '';
  const m = raw.match(new RegExp(`${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

async function loginAs(env, sub, name = 'テスト利用者', claims = {}) {
  const start = await worker.fetch(new Request('https://local.test/admin/auth/login'), env);
  assert.equal(start.status, 302);
  const loc = new URL(start.headers.get('location'));
  assert.equal(loc.origin + loc.pathname, 'https://access.line.me/oauth2/v2.1/authorize');
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(loc.searchParams.get('bot_prompt'), 'normal');
  assert.ok(loc.searchParams.get('code_challenge'));
  const state = loc.searchParams.get('state');
  const nonce = loc.searchParams.get('nonce');
  const oauth = cookieOf(start, 'asista_oauth');
  assert.equal(oauth, state);

  const orig = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    const body = String(opts?.body ?? '');
    if (String(url).includes('/oauth2/v2.1/token')) {
      assert.match(body, /code_verifier=/);
      assert.match(body, /client_secret=login-secret/);
      return Response.json({id_token: 'id-token', access_token: 'access'});
    }
    if (String(url).includes('/oauth2/v2.1/verify')) {
      assert.match(body, new RegExp(`nonce=${nonce}`));
      return Response.json({iss: 'https://access.line.me', aud: '1234567890', sub, nonce, name, exp: Math.floor(NOW / 1000) + 3600, ...claims});
    }
    return orig(url, opts);
  };
  try {
    return await worker.fetch(new Request(`https://local.test/admin/auth/callback?code=abc&state=${state}`, {
      headers: {cookie: `asista_oauth=${oauth}`}
    }), env);
  } finally { globalThis.fetch = orig; }
}

test('ログイン開始: PKCE・state・nonce・友だち追加を付け、秘密は URL に出さない', async () => {
  const {env} = fixture();
  loginEnv(env);
  const res = await worker.fetch(new Request('https://local.test/admin/auth/login'), env);
  const loc = res.headers.get('location');
  const q = new URL(loc).searchParams;
  assert.equal(q.get('redirect_uri'), 'https://local.test/admin/auth/callback');
  assert.equal(q.get('scope'), 'openid profile');
  assert.equal(q.get('bot_prompt'), 'normal');
  assert.equal(q.get('client_id'), '1234567890');
  assert.doesNotMatch(loc, /login-secret|ID_HASH/);
  assert.equal((await worker.fetch(new Request('https://local.test/auth/line/callback'), env)).status, 404);
  const set = res.headers.getSetCookie?.()[0] ?? res.headers.get('set-cookie');
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  assert.match(set, /Secure/);
  assert.match(set, /Path=\/admin/);
});

test('管理者以外の LINE ログインは拒否し、利用者を作らない', async () => {
  const {env, sql} = fixture();
  loginEnv(env);
  const res = await loginAs(env, OTHER);
  assert.equal(res.status, 403);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM users').get().n, 0);
  assert.equal(cookieOf(res, 'asista_session'), null);
});

test('state が一致しないコールバックは拒否する', async () => {
  const {env} = fixture();
  loginEnv(env);
  const start = await worker.fetch(new Request('https://local.test/admin/auth/login'), env);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const res = await worker.fetch(new Request(`https://local.test/admin/auth/callback?code=abc&state=${state}`, {
    headers: {cookie: 'asista_oauth=different'}
  }), env);
  assert.equal(res.status, 401);
});

test('管理者はログインでき、参加していない会話は見えない', async () => {
  const {env, sql, send, start, msg} = fixture();
  loginEnv(env);
  await send([start, msg(2, '架空の本文', 'test', ADMIN)]);
  const conv = sql.prepare(`SELECT id FROM conversations WHERE external_key='test'`).get().id;
  sql.prepare(`INSERT INTO conversations(channel,external_key,created) VALUES('line','other-group',1)`).run();
  const other = sql.prepare(`SELECT id FROM conversations WHERE external_key='other-group'`).get().id;
  sql.prepare(`INSERT OR IGNORE INTO workspace_conversations(workspace_id,conversation_id) VALUES(1,?)`).run(other);
  sql.prepare(`INSERT INTO tasks(conversation_id,job_id,key,title,assignee,requester,commitment,confidence,needs_confirmation,status,created,updated)
    VALUES(?,1,'T9','他グループの作業','P1','P2',1,0.9,0,'open',1,1)`).run(other);
  sql.prepare(`INSERT INTO participants(conversation_id,alias,id_hash,first_seen) VALUES(?, 'P1', ?, 1)`)
    .run(other, await hashId(env.ID_HASH_KEY, 'line', OTHER));

  const res = await loginAs(env, ADMIN, 'おかぴ');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://local.test/admin/');
  const session = cookieOf(res, 'asista_session');
  assert.ok(session);
  const set = (res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie')]).join('\n');
  assert.match(set, /asista_session=/);
  assert.match(set, /HttpOnly/);

  const home = await worker.fetch(new Request('https://local.test/admin/api/conversations', {headers: {cookie: `asista_session=${session}`}}), env);
  assert.equal(home.status, 200);
  const body = await home.json();
  assert.equal(body.demo, false);
  assert.deepEqual(body.items.map(i => i.id), [conv]);
  assert.doesNotMatch(JSON.stringify(body), /U[0-9a-f]{32}|other-group|架空の本文/);

  const hidden = await worker.fetch(new Request(`https://local.test/admin/api/conversations/${other}`, {headers: {cookie: `asista_session=${session}`}}), env);
  assert.equal(hidden.status, 404);
  const hiddenTask = await worker.fetch(new Request('https://local.test/admin/api/tasks/1', {headers: {cookie: `asista_session=${session}`}}), env);
  // 他グループのタスク ID が自分の範囲に無ければ 404（自分の会話にタスクが無ければ id 1 も 404）
  assert.equal(hiddenTask.status, 404);

  const logout = await worker.fetch(new Request('https://local.test/admin/auth/logout', {
    method: 'POST', headers: {cookie: `asista_session=${session}`, origin: 'https://local.test'}
  }), env);
  assert.equal(logout.status, 200);
  const after = await worker.fetch(new Request('https://local.test/admin/api/home', {headers: {cookie: `asista_session=${session}`}}), env);
  assert.equal(after.status, 401);
});

test('ログインしただけでは、どの会話にも参加していなければ一覧は空', async () => {
  const {env, send, start, msg} = fixture();
  loginEnv(env);
  await send([start, msg(2, '他人の発言', 'test', OTHER)]);
  const res = await loginAs(env, ADMIN);
  const session = cookieOf(res, 'asista_session');
  const list = await worker.fetch(new Request('https://local.test/admin/api/conversations', {headers: {cookie: `asista_session=${session}`}}), env);
  assert.equal(list.status, 200);
  assert.deepEqual((await list.json()).items, []);
});

test('ログアウトは別オリジンからの POST を拒否する', async () => {
  const {env} = fixture();
  loginEnv(env);
  const res = await worker.fetch(new Request('https://local.test/admin/auth/logout', {
    method: 'POST', headers: {origin: 'https://evil.test'}
  }), env);
  assert.equal(res.status, 403);
});

test('nonce や aud が違う ID トークンは拒否する', async () => {
  const {env, sql} = fixture();
  loginEnv(env);
  assert.equal((await loginAs(env, ADMIN, 'おかぴ', {nonce: 'forged'})).status, 401);
  assert.equal((await loginAs(env, ADMIN, 'おかぴ', {aud: '999'})).status, 401);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM users').get().n, 0);
});

test('ペアリングした会話はワークスペースに結ばれる', async () => {
  const {env, sql, send, start} = fixture();
  assert.equal(await send([start]), 200);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM workspace_conversations').get().n, 1);
});

test('ログイン設定が無いときはログインを始めず、Webhook は従来どおり', async () => {
  const {env, send} = fixture();
  assert.equal((await worker.fetch(new Request('https://local.test/admin/auth/login'), env)).status, 503);
  assert.equal(await send([]), 200);
});
