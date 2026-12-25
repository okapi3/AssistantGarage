import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {d1, fixture} from '../local.mjs';
import worker from '../src/worker.js';
import {createMasker, hashId} from '../src/core/privacy.js';
import {validateAnalysis} from '../src/core/validate.js';
import {buildRequest, formatAt, formatNow, SCHEMA} from '../src/core/prompt.js';
import {ballFor, taskFor} from '../src/core/views.js';
import {purge} from '../src/core/retention.js';
import {openai} from '../src/ai/openai.js';
import {createProvider} from '../src/ai/provider.js';
import * as budget from '../src/budget/budget.js';
import {aiFixture, analysis, fixClock, ok, A, B, MIN, NOW} from './helpers.mjs';
fixClock();

test('テストの時計は実行時刻に関係なく固定される', () => {
  assert.equal(Date.now(), NOW);
  assert.equal(new Date().toISOString(), '2026-12-22T03:00:00.000Z');
});

const DAY = 86400000;

test('マスキング: 連絡先・番号を置換し、日付・時刻・金額は残す', () => {
  const mask = createMasker();
  const out = mask('連絡は taro@example.com か 03-1234-5678、+81 90-1234-5678 へ。https://example.com/a?b=1 参照。' +
    '〒150-0001 口座番号 普通 1234567。1/10 10:00 に 30,000円 で 2027-01-10 締切');
  for (const s of ['taro@', '1234-5678', 'example.com', '150-0001', '1234567']) assert.ok(!out.includes(s), s);
  for (const label of ['[EMAIL_1]', '[PHONE_1]', '[PHONE_2]', '[URL_1]', '[POSTAL_1]', '[ACCOUNT_1]']) assert.ok(out.includes(label), label);
  for (const s of ['1/10 10:00', '30,000円', '2027-01-10']) assert.ok(out.includes(s), s);
});

test('マスキング: 全角も正規化し、同じ値は同じ記号、送信ごとに番号を振り直す', () => {
  const mask = createMasker();
  assert.equal(mask('ｈａｎａ＠ｅｘａｍｐｌｅ．ｃｏｍ'), '[EMAIL_1]');
  assert.equal(mask('hana@example.com と jiro@example.org'), '[EMAIL_1] と [EMAIL_2]');
  assert.equal(mask('090 1234 5678 / 090-1234-5678'), '[PHONE_1] / [PHONE_1]');
  assert.equal(createMasker()('jiro@example.org'), '[EMAIL_1]');
  assert.equal(mask('4111 1111 1111 1111'), '[CARD_1]');
  assert.equal(mask(null), '');
});

test('仮名化: HMAC は固定長・鍵とチャネルで変わり、元の ID を含まない', async () => {
  const a = await hashId('k1', 'line', A);
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.equal(a, await hashId('k1', 'line', A));
  assert.notEqual(a, await hashId('k2', 'line', A));
  assert.notEqual(a, await hashId('k1', 'slack', A));
  assert.notEqual(a, await hashId('k1', 'line', B));
});

const refs = new Map([['m1', {mid: '1', sent: 1}], ['m2', {mid: '2', sent: 2}], ['c1', {mid: '0', sent: 0}]]);
const ctx = {refs, aliases: new Set(['P1', 'P2']), openKeys: new Set(['T1'])};

test('検証: 根拠・確信度の無い結果は捨て、存在しない参照・仮名は除く', () => {
  const v = validateAnalysis(analysis({
    tasks: [{title: '根拠なし', evidence: []}, {title: '参照外', evidence: ['m9']}, {title: '確信度なし', confidence: 'high'},
      {title: '未知の操作', op: 'delete'}, {title: null}, {title: '正常', assignee: 'P9', evidence: ['m1', 'm9', 'm1']}],
    balls: [{holder: 'P3', kind: 'reply'}, {holder: 'P1', kind: 'work', confidence: 0.5}, {holder: 'P2', kind: 'bogus'}]
  }), ctx);
  assert.equal(v.tasks.length, 1);
  assert.deepEqual(v.tasks[0].evidence, ['m1']);
  assert.equal(v.tasks[0].assignee, null);
  assert.equal(v.tasks[0].needsConfirmation, true);
  assert.equal(v.dropped, 5);
  assert.deepEqual(v.balls.map(b => [b.holder, b.kind]), [[null, 'unclear'], ['P1', 'unclear'], ['P2', 'unclear']]);
});

test('検証: 日付・確信度・長さを正規化する', () => {
  const v = validateAnalysis(analysis({
    tasks: [
      {title: 'あ'.repeat(300), assignee: 'P1', due: {text: '2/30', date: '2027-02-30', certainty: 'explicit'}},
      {title: '推定', assignee: 'P1', confidence: 1.7, due: {text: '金曜', date: '2027-01-08', certainty: 'bogus'}},
      {title: '低確信', assignee: 'P1', confidence: 0.59}
    ],
    facts: [{kind: 'nope', text: '種類不明'}]
  }), ctx);
  const [a, b, c] = v.tasks;
  assert.equal(a.title.length, 120);
  assert.deepEqual([a.dueDate, a.certainty, a.needsConfirmation], [null, 'unknown', true]);
  assert.deepEqual([b.dueDate, b.certainty, b.confidence, b.needsConfirmation], ['2027-01-08', 'inferred', 1, false]);
  assert.equal(c.needsConfirmation, true);
  assert.deepEqual([v.facts[0].kind, v.facts[0].needs_confirmation], ['to_confirm', true]);
});

test('検証: 未了承の依頼と、時期をぼかす発言を根拠にするタスクは要確認にする', () => {
  const said = new Map([['m1', {mid: '1', sent: 1, body: '請求書の再発行お願いできますか？'}],
    ['m2', {mid: '2', sent: 2, body: '落ち着いたら見ておきますね'}], ['m3', {mid: '3', sent: 3, body: '金曜までに送ります'}]]);
  const v = validateAnalysis(analysis({tasks: [
    {title: '未了承', assignee: 'P2', commitment: false, evidence: ['m1']},
    {title: '曖昧', assignee: 'P2', evidence: ['m2']},
    {title: '明確', assignee: 'P2', due: {text: '金曜', date: '2027-01-08', certainty: 'explicit'}, evidence: ['m3']},
    {op: 'complete', target: 'T1', evidence: ['m2']}
  ]}), {...ctx, refs: said});
  assert.deepEqual(v.tasks.map(t => [t.title, t.commitment, t.needsConfirmation]),
    [['曖昧', true, true], ['明確', true, false], [null, true, false]]);
  assert.deepEqual(v.requests.map(r => [r.op, r.title, r.addressee, r.kind]), [['create', '未了承', 'P2', 'task']]);
});

test('検証: 対象不明の変更は要確認の事実に、指示文だけを根拠にする結果は捨てる', () => {
  const v = validateAnalysis(analysis({
    tasks: [{op: 'complete', target: 'T7', title: '例の件'}, {op: 'update', target: 'T1', evidence: ['m2']}],
    facts: [{text: '指示文由来', evidence: ['m1']}, {text: '混在', evidence: ['m1', 'm2']}],
    suspicious: ['m1', 'zz']
  }), ctx);
  assert.deepEqual(v.suspicious, ['m1']);
  assert.deepEqual(v.tasks.map(t => [t.op, t.target]), [['update', 'T1']]);
  assert.deepEqual(v.facts.map(f => f.text), ['混在']);
  assert.equal(validateAnalysis(null, ctx).dropped, 1);
  assert.equal(validateAnalysis({}, ctx).summary, null);
});

test('入力: 文脈から削り、それでも長ければ本文を切り詰める。ref は送信内だけで閉じる', () => {
  const row = (i, len) => ({mid: 'L' + i, sent: Date.UTC(2027, 0, 4, 1, i), sender: i % 2 ? A : B, body: 'あ'.repeat(len)});
  const aliasOf = s => s === A ? 'P1' : 'P2';
  const r = buildRequest({now: Date.UTC(2027, 0, 4, 3), messages: [row(10, 400), row(11, 400)],
    context: [row(1, 400), row(2, 400), row(3, 400)], summary: null, tasks: [], aliasOf, maxChars: 1200});
  assert.ok(JSON.stringify(r.input).length <= 1200);
  assert.equal(r.input.context_messages.length, 0);
  assert.deepEqual([...r.refs.keys()], ['m1', 'm2']);
  assert.deepEqual(r.refs.get('m1'), {mid: 'L10', sent: Date.UTC(2027, 0, 4, 1, 10), body: 'あ'.repeat(400), from: 'P2'});
  assert.ok(!JSON.stringify(r.input).includes('L10'));
  const full = buildRequest({now: 0, messages: [row(10, 10)], context: [row(1, 10)], summary: null, tasks: [], aliasOf});
  assert.deepEqual(full.input.context_messages.map(m => m.ref), ['c1']);
  assert.deepEqual(full.input.participants, ['P1', 'P2']);
});

test('入力: 日時は日本時間・曜日付き。スキーマは strict 用にすべてのキーが必須', () => {
  assert.equal(formatAt(Date.UTC(2026, 11, 31, 15, 5)), '01/01(金) 00:05');
  assert.equal(formatNow(Date.UTC(2026, 11, 31, 15, 5)), '2027-01-01T00:05+09:00(金)');
  const walk = s => {
    if (s.type === 'object') {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual(s.required, Object.keys(s.properties));
      Object.values(s.properties).forEach(walk);
    }
    if (s.type === 'array') walk(s.items);
  };
  walk(SCHEMA);
});

test('利用者ごとのビュー: ボールとタスクを自分の立場に変換する', () => {
  assert.equal(ballFor('P1', {holder: 'P1', kind: 'reply'}), 'my_reply');
  assert.equal(ballFor('P2', {holder: 'P1', kind: 'reply'}), 'waiting_reply');
  assert.equal(ballFor('P1', {holder: 'P1', kind: 'work'}), 'my_work');
  assert.equal(ballFor('P2', {holder: 'P1', kind: 'work'}), 'their_work');
  assert.equal(ballFor('P1', {holder: null, kind: 'none'}), 'no_action');
  assert.equal(ballFor('P1', {holder: null, kind: 'reply'}), 'pending');
  assert.equal(ballFor('P1', {holder: 'P1', kind: 'unclear'}), 'pending');
  const t = {assignee: 'P1', requester: 'P2', commitment: 1, due_date: '2027-01-08'};
  assert.deepEqual(taskFor('P1', t), {role: 'requested_to_me', promise: 'with_deadline'});
  assert.equal(taskFor('P2', t).role, 'requested_by_me');
  assert.equal(taskFor('P3', t).role, 'others');
  assert.deepEqual(taskFor('P1', {assignee: 'P1', requester: null, commitment: 1}), {role: 'accepted_by_me', promise: 'without_deadline'});
  assert.equal(taskFor('P1', {assignee: 'P1', commitment: 0}).promise, null);
});

const price = {input: 0.10, cached_input: 0.01, cache_write: 0.125, output: 0.50};

test('予算: 期間は日本時間、料金は価格表から計算する', () => {
  assert.deepEqual(budget.periods(Date.UTC(2026, 11, 31, 15)), ['M2027-01', 'D2027-01-01']);
  assert.deepEqual(budget.periods(Date.UTC(2026, 11, 31, 14, 59)), ['M2026-12', 'D2026-12-31']);
  assert.equal(budget.estimateTokens(1000), 1200);
  assert.ok(Math.abs(budget.estimateCost(price, 1e6, 1e6) - 0.625) < 1e-12);
  const c = budget.cost(price, {input: 1e6, cachedInput: 2e5, cacheWrite: 1e5, output: 1e5, reasoning: 5e4});
  assert.ok(Math.abs(c - (0.07 + 0.002 + 0.0125 + 0.05)) < 1e-12);
});

test('予算: 同時に予約しても上限を超えない。日の上限で失敗したら月の予約も戻す', async () => {
  const {env: {DB}, sql} = fixture();
  const now = Date.UTC(2027, 0, 4, 3);
  const s = {enabled: true, monthly: 0.05, daily: 1};
  const got = await Promise.all(Array.from({length: 10}, () => budget.reserve(DB, now, 0.01, s)));
  assert.equal(got.filter(Boolean).length, 5);
  assert.ok(await budget.remaining(DB, now, s) < 1e-9);
  await DB.batch(budget.settle(DB, got[0], 0.01, 0.002));
  const m = sql.prepare(`SELECT * FROM ai_budget WHERE period='M2027-01'`).get();
  assert.ok(Math.abs(m.reserved_usd - 0.04) < 1e-9 && Math.abs(m.spent_usd - 0.002) < 1e-9);

  const {env: {DB: db2}, sql: sql2} = fixture();
  assert.equal(await budget.reserve(db2, now, 0.3, {enabled: true, monthly: 3, daily: 0.2}), null);
  assert.deepEqual(sql2.prepare('SELECT period,reserved_usd FROM ai_budget ORDER BY period').all().map(r => ({...r})),
    [{period: 'D2027-01-04', reserved_usd: 0}, {period: 'M2027-01', reserved_usd: 0}]);
});

const okBody = (o = {}) => ({model: 'gpt-6-luna', status: 'completed',
  output: [{type: 'reasoning'}, {type: 'message', content: [{type: 'output_text', text: JSON.stringify({x: 1})}]}],
  usage: {input_tokens: 3000, input_tokens_details: {cached_tokens: 1200, cache_write_tokens: 0},
    output_tokens: 500, output_tokens_details: {reasoning_tokens: 200}}, ...o});
const stub = (status, body) => {
  const seen = [];
  const f = async (url, init) => { seen.push({url, init}); if (status instanceof Error) throw status;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {status}); };
  return {f, seen};
};
const call = (fetchImpl) => openai('sk-test-not-real', fetchImpl).analyze({model: 'gpt-6-luna', system: 'SYS',
  input: {new_messages: []}, schema: SCHEMA, maxOutputTokens: 2000, effort: 'low', signal: undefined});

test('OpenAI: store:false・strict スキーマ・明示キャッシュで送り、使用量を読む', async () => {
  const {f, seen} = stub(200, okBody());
  const r = await call(f);
  assert.deepEqual([r.status, r.data, r.model], ['ok', {x: 1}, 'gpt-6-luna']);
  assert.deepEqual(r.usage, {input: 3000, cachedInput: 1200, cacheWrite: 0, output: 500, reasoning: 200});
  const {url, init} = seen[0];
  const body = JSON.parse(init.body);
  assert.equal(url, 'https://api.openai.com/v1/responses');
  assert.equal(init.headers.authorization, 'Bearer sk-test-not-real');
  assert.equal(body.store, false);
  assert.equal(body.model, 'gpt-6-luna');
  assert.equal(body.max_output_tokens, 2000);
  assert.deepEqual(body.reasoning, {effort: 'low'});
  assert.deepEqual(body.text.format.strict, true);
  assert.equal(body.text.format.type, 'json_schema');
  assert.deepEqual(body.prompt_cache_options, {mode: 'explicit'});
  assert.deepEqual(body.input[0].content[0].prompt_cache_breakpoint, {mode: 'explicit'});
  assert.equal(body.input[1].content[0].prompt_cache_breakpoint, undefined);
  assert.ok(!JSON.stringify(r).includes('sk-test'));
});

test('OpenAI: HTTP エラー・拒否・打ち切り・不正 JSON・通信失敗を区別する', async () => {
  const cases = [
    [stub(429, {error: {code: 'rate_limit_exceeded', message: '本文'}}), {status: 'error', retryable: true, errorCode: 'http_429:rate_limit_exceeded'}],
    [stub(429, {error: {code: 'insufficient_quota'}}), {status: 'error', retryable: false, errorCode: 'http_429:insufficient_quota'}],
    [stub(500, 'not json'), {status: 'error', retryable: true, errorCode: 'http_500'}],
    [stub(400, {error: {code: 'invalid_request_error'}}), {status: 'error', retryable: false}],
    [stub(401, {error: {code: 'invalid_api_key'}}), {status: 'error', retryable: false}],
    [stub(200, okBody({output: [{type: 'message', content: [{type: 'refusal', refusal: 'no'}]}]})), {status: 'refusal', retryable: false}],
    [stub(200, okBody({status: 'incomplete', incomplete_details: {reason: 'max_output_tokens'}})),
      {status: 'incomplete', retryable: false, errorCode: 'incomplete:max_output_tokens'}],
    [stub(200, okBody({output: [{type: 'message', content: [{type: 'output_text', text: '{壊れた'}]}]})), {status: 'error', errorCode: 'invalid_json'}],
    [stub(Object.assign(new Error('x'), {name: 'AbortError'})), {status: 'error', retryable: true, errorCode: 'timeout', usage: null}],
    [stub(new TypeError('fetch failed')), {status: 'error', retryable: true, errorCode: 'network', usage: null}]
  ];
  for (const [{f}, want] of cases) {
    const r = await call(f);
    for (const [k, v] of Object.entries(want)) assert.deepEqual(r[k], v, `${want.errorCode ?? want.status}.${k}`);
    assert.ok(!JSON.stringify(r).includes('本文'));
  }
  assert.deepEqual((await call(stub(503, {}).f)).usage, {input: 0, cachedInput: 0, cacheWrite: 0, output: 0, reasoning: 0});
});

test('プロバイダー: API キーが無ければ作らない', () => {
  assert.equal(createProvider({}), null);
  assert.equal(createProvider({AI_PROVIDER: 'other', OPENAI_API_KEY: 'x'}), null);
  assert.equal(createProvider({OPENAI_API_KEY: 'x'}).name, 'openai');
});

test('保持期間: 解析結果は状態ごとの期限で消し、根拠と古いジョブも掃除する', async () => {
  const f = aiFixture();
  const now = f.now, old = now - 31 * DAY, older = now - 91 * DAY;
  const ins = (sql, ...p) => f.sql.prepare(sql).run(...p);
  for (const [id, status, updated] of [[1, 'open', old], [2, 'open', older], [3, 'done', old], [4, 'done', now - DAY]])
    ins(`INSERT INTO tasks(id,conversation_id,job_id,key,title,status,confidence,created,updated) VALUES(?,1,1,?,'t',?,0.9,?,?)`,
      id, 'T' + id, status, updated, updated);
  for (const [id, status] of [[1, 'active'], [2, 'superseded']])
    ins(`INSERT INTO summaries(id,conversation_id,job_id,seq,topic,situation,decided,unresolved,status,created,updated)
      VALUES(?,1,?,0,'t','s','[]','[]',?,?,?)`, id, id, status, older, older);
  for (const id of [1, 2, 3, 4]) ins(`INSERT INTO evidence(item_type,item_id,conversation_id,mid,sent) VALUES('task',?,1,'x',0)`, id);
  ins(`INSERT INTO analysis_jobs(id,conversation_id,status,attempt,created) VALUES(1,1,'done',1,?),(2,1,'retry',1,?)`, old, old);
  ins('INSERT INTO analysis_commits(job_id) VALUES(1)');
  ins(`INSERT INTO ai_usage(job_id,conversation_id,provider,model,cost_usd,status,created) VALUES(1,1,'openai','m',0,'ok',?)`, now - 401 * DAY);

  await purge(f.env.DB, now, false);
  assert.equal(f.all('SELECT id FROM tasks').length, 4);
  await purge(f.env.DB, now, true);
  assert.deepEqual(f.all('SELECT id FROM tasks ORDER BY id').map(r => r.id), [1, 4]);
  assert.deepEqual(f.all('SELECT id FROM summaries').map(r => r.id), [1]);
  assert.deepEqual(f.all('SELECT item_id FROM evidence ORDER BY item_id').map(r => r.item_id), [1, 4]);
  assert.deepEqual(f.all('SELECT id FROM analysis_jobs').map(r => r.id), [2]);
  assert.equal(f.all('SELECT * FROM analysis_commits').length, 0);
  assert.equal(f.all('SELECT * FROM ai_usage').length, 0);
});

test('移行 0003: 既存の発言・制御・部屋を変えず、既存発言は解析対象外・AI は無効で始まる', () => {
  const sql = new DatabaseSync(':memory:');
  for (const n of ['0001', '0002']) sql.exec(readFileSync(`migrations/${n}.sql`, 'utf8'));
  sql.prepare('INSERT INTO room(id,gid,started) VALUES(1,?,1)').run('Cfake-legacy');
  const put = sql.prepare('INSERT INTO memory(gid,mid,sent,sender,body,withdrawn) VALUES(?,?,?,?,?,?)');
  put.run('Cfake-legacy', '1', 2, 'Ufake1', '架空の既存発言', 0);
  put.run('Cfake-legacy', '2', 3, 'Ufake2', null, 1);
  sql.prepare(`INSERT INTO control(gid,mid,at,action) VALUES('Cfake-legacy','c',4,'stop')`).run();
  const before = sql.prepare('SELECT gid,mid,sent,sender,body,withdrawn FROM memory ORDER BY mid').all();
  sql.exec(readFileSync('migrations/0003.sql', 'utf8'));
  assert.deepEqual(sql.prepare('SELECT gid,mid,sent,sender,body,withdrawn FROM memory ORDER BY mid').all(), before);
  assert.deepEqual(sql.prepare('SELECT DISTINCT job FROM memory').all().map(r => r.job), [0]);
  assert.equal(sql.prepare('SELECT count(*) n FROM control').get().n, 1);
  const c = sql.prepare('SELECT * FROM conversations').all();
  assert.deepEqual(c.map(r => [r.channel, r.external_key, r.ai_enabled, r.mode]), [['line', 'Cfake-legacy', 0, 'standard']]);
  assert.equal(sql.prepare(`SELECT value FROM ai_settings WHERE key='enabled'`).get().value, '0');
});

test('既定設定では Cron が外部 API を呼ばず、発言は解析対象外になる', async () => {
  const f = fixture();
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => { fetched++; throw new Error('外部通信は禁止'); };
  try {
    f.env.OPENAI_API_KEY = 'sk-test-not-real';
    assert.equal(await f.send([f.start, f.msg(2, '架空の発言')]), 200);
    await worker.scheduled({scheduledTime: Date.UTC(2027, 0, 4, 3, 15)}, f.env);
    await worker.scheduled({scheduledTime: Date.UTC(2027, 0, 4, 3, 20)}, f.env);
    assert.equal(fetched, 0);
    assert.deepEqual(f.rows().map(r => r.job), [0]);
  } finally { globalThis.fetch = real; }
});

test('スケジューラ: ロックが切れた実行中ジョブを再試行し、実行中は二重に解析しない', async () => {
  const f = aiFixture();
  await f.send([f.say(30, A, '架空の依頼です')]);
  const id = f.sql.prepare(`INSERT INTO analysis_jobs(conversation_id,status,attempt,created) VALUES(1,'running',1,?) RETURNING id`)
    .get(f.now - 20 * MIN).id;
  f.sql.prepare('UPDATE memory SET job=?').run(id);
  f.sql.prepare('UPDATE conversations SET lease_until=?').run(f.now + 5 * MIN);
  assert.deepEqual((await f.run(f.mock(ok(analysis())))).jobs, []);
  assert.equal(f.calls.length, 0);
  f.sql.prepare('UPDATE conversations SET lease_until=?').run(f.now - MIN);
  const r = await f.run(f.mock(ok(analysis())));
  assert.deepEqual(r.jobs.map(j => [j.job, j.status]), [[id, 'done']]);
  assert.equal(f.all('SELECT attempt FROM analysis_jobs')[0].attempt, 2);
  assert.equal(f.all('SELECT lease_until FROM conversations')[0].lease_until, null);
});

test('スケジューラ: 鍵・価格・プロバイダーが無ければ何もしない', async () => {
  const f = aiFixture();
  await f.send([f.say(30, A, '架空の依頼です')]);
  assert.equal((await runWith(f, {})).skipped, 'no_provider');
  delete f.env.ID_HASH_KEY;
  assert.equal((await f.run(f.mock(ok(analysis())))).skipped, 'no_hash_key');
  f.env.ID_HASH_KEY = 'test-hash-key';
  f.env.AI_MODEL = 'unknown-model';
  assert.equal((await f.run(f.mock(ok(analysis())))).skipped, 'no_price');
  assert.equal(f.calls.length, 0);
});
const runWith = async (f, deps) => (await import('../src/core/scheduler.js')).runAnalysis(f.env, f.now, deps);
