// 実 API 検証の実行役。解析の流れ（マスキング・入力組み立て・検証・確定）はローカルのメモリ内 SQLite で本番と同じコードを通し、
// OpenAI の呼び出しだけを検証用 Worker（Version URL）に中継する。架空の会話だけを使い、本番 D1 には接続しない。
// 使い方: EVAL_URL=https://<version>-assistant-garage-test.<subdomain>.workers.dev node eval/run.mjs [--pass 1] [--only id,id]
//         [--set holdout]（改善に使っていない新規シナリオ） [--concurrency 4] [--max-usd 0.10]（この実行での上限）
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {aiFixture, GROUP, USERS, MIN} from '../tests/helpers.mjs';
import {SCHEMA, SYSTEM_PROMPT} from '../src/core/prompt.js';
import * as budget from '../src/budget/budget.js';

// 架空データの実 API 検証は月額合計 $1 まで（AGENTS.md）。台帳は日本時間の月ごとに集計する。
const LIMIT = 1.00;
const MONTH = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7);
const MAX_OUTPUT = 2000;
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const set = arg('--set') ?? 'cases';
const cases = set === 'holdout' ? (await import('./holdout.mjs')).holdout : (await import('./cases.mjs')).cases;
const CONCURRENCY = Number(arg('--concurrency') ?? 4);
const RUN_LIMIT = Number(arg('--max-usd') ?? 0.10);
const pass = Number(arg('--pass') ?? 1);
const only = arg('--only')?.split(',');
const url = process.env.EVAL_URL;
if (!url) throw new Error('EVAL_URL が未設定');
const {TOKEN} = await import('./.local/token.js');
mkdirSync('eval/.local', {recursive: true});
const ledgerPath = 'eval/.local/ledger.json';
const saved = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : null;
// 月の記録が無い台帳は 2026-12 の分（v0.2 の検証）。
const ledger = saved && (saved.month ?? '2026-12') === MONTH ? {...saved, month: MONTH} : {month: MONTH, spent: 0, calls: 0};
const startSpent = ledger.spent;
const saveLedger = () => writeFileSync(ledgerPath, JSON.stringify(ledger));
let reserved = 0, halted = null;

const out = (...s) => process.stdout.write(s.join(' ') + '\n');
console.log = () => {};
const BASE_START = Date.UTC(2026, 11, 19, 15, 0);
const at = s => {
  const [, mo = '12', d = '22', h, mi] = s.match(/^(?:(\d{2})\/(\d{2}) )?(\d{2}):(\d{2})$/);
  return Date.UTC(2026, Number(mo) - 1, Number(d), Number(h) - 9, Number(mi));
};
const who = x => USERS['ABCDE'.indexOf(x)];

async function runCase(c) {
  const now = Date.now();
  const f = aiFixture({pairedMinutesAgo: (now - BASE_START) / MIN});
  const p = await budget.price(f.env.DB, 'openai', 'gpt-6-luna', f.now);
  const calls = [], raw = [], inputs = [], history = [], jobs = [];
  const provider = {name: 'openai', analyze: async req => {
    if (req.system !== SYSTEM_PROMPT) throw new Error('system prompt mismatch');
    const sent = JSON.stringify(req.input);
    for (const id of [GROUP, ...USERS, ...f.ids]) if (sent.includes(id)) throw new Error('送信内容に ID が含まれる');
    const worst = budget.estimateCost(p, budget.estimateTokens(SYSTEM_PROMPT.length + sent.length + JSON.stringify(SCHEMA).length), MAX_OUTPUT);
    if (halted || ledger.spent + reserved + worst > LIMIT || ledger.spent - startSpent + reserved + worst > RUN_LIMIT) {
      halted ??= 'budget';
      return {status: 'error', retryable: false, usage: {input: 0, cachedInput: 0, cacheWrite: 0, output: 0, reasoning: 0}, errorCode: 'eval_budget_stop'};
    }
    reserved += worst;
    const started = Date.now();
    let body, cost = worst;
    try {
      const res = await fetch(`${url}/eval`, {method: 'POST', signal: AbortSignal.timeout(80000),
        headers: {authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json'}, body: JSON.stringify({input: req.input})});
      if (res.status !== 200) {
        if (res.status < 500) cost = 0;
        body = {status: 'error', retryable: false, usage: null, errorCode: `eval_http_${res.status}`};
      } else {
        body = await res.json();
        if (body.usage) cost = budget.cost(p, body.usage);
      }
    } catch (err) {
      body = {status: 'error', retryable: false, usage: null, errorCode: err?.name === 'TimeoutError' ? 'eval_timeout' : 'eval_network'};
    } finally {
      reserved -= worst;
      ledger.spent += cost;
      if (cost > 0 || body?.usage) ledger.calls++;
      saveLedger();
    }
    calls.push({status: body.status, errorCode: body.errorCode ?? null, model: body.model ?? null, usage: body.usage, cost,
      ms: body.ms ?? null, rtt: Date.now() - started});
    raw.push(body.data ?? null);
    inputs.push(req.input);
    // モデルが使えない・認証失敗・リクエスト不正は、続けても同じ結果になるので全体を止める。
    if (/http_(400|401|403|404)|eval_http_(401|410|413)/.test(body.errorCode ?? '')) halted ??= body.errorCode;
    return body;
  }};

  for (const ph of c.phases) {
    const status = await f.send(ph.msgs.map(([t, x, text]) => f.say((f.now - at(t)) / MIN, who(x), text)));
    if (status !== 200) throw new Error(`webhook ${status}`);
    const r = await f.run(provider, (f.now - at(ph.run)) / MIN);
    jobs.push(r);
    history.push(f.all("SELECT * FROM tasks WHERE key='T1'")[0] ?? null);
  }
  const v = {
    requests: f.all('SELECT key,title,requester,addressee,kind,status,confidence,needs_confirmation FROM requests ORDER BY id'),
    tasks: f.all('SELECT key,title,assignee,requester,due_date,due_text,due_certainty,commitment,status,confidence,needs_confirmation FROM tasks ORDER BY id'),
    facts: f.all(`SELECT kind,text,value,confidence,needs_confirmation,job_id,state FROM facts WHERE status='active'
      AND state IN ('confirmed','proposed') ORDER BY id`),
    balls: f.all(`SELECT holder,kind,about,confidence FROM balls WHERE status='active' ORDER BY id`),
    summary: (s => s && {...s, decided: JSON.parse(s.decided), unresolved: JSON.parse(s.unresolved)})(
      f.all(`SELECT topic,situation,decided,unresolved FROM summaries WHERE status='active' ORDER BY id DESC LIMIT 1`)[0]),
    revisions: f.all('SELECT r.op, t.key, r.diff FROM task_revisions r JOIN tasks t ON t.id=r.task_id ORDER BY r.id'),
    lastJob: f.all('SELECT max(id) id FROM analysis_jobs')[0].id,
    history, raw
  };
  const ng = [], warn = [];
  if (calls.length !== c.phases.length || calls.some(x => x.status !== 'ok')) ng.push(`API 呼び出し ${calls.map(x => x.status + (x.errorCode ? `(${x.errorCode})` : '')).join(', ') || 'なし'}`);
  else c.judge(v, {ng: m => ng.push(m), warn: m => warn.push(m)});
  return {id: c.id, area: c.area, title: c.title, expect: c.expect, phases: c.phases, grade: ng.length ? 'NG' : warn.length ? '注意' : 'OK',
    ng, warn, calls, inputs, view: v, jobs};
}

const todo = cases.filter(c => !only || only.includes(c.id));
const results = [];
let next = 0;
await Promise.all(Array.from({length: CONCURRENCY}, async () => {
  while (next < todo.length && !halted) {
    const c = todo[next++];
    const r = await runCase(c);
    results.push(r);
    out(`${r.grade.padEnd(2)} ${c.id.padEnd(10)} $${r.calls.reduce((s, x) => s + x.cost, 0).toFixed(5)} ${[...r.ng, ...r.warn].join(' | ')}`);
  }
}));
results.sort((a, b) => todo.indexOf(cases.find(c => c.id === a.id)) - todo.indexOf(cases.find(c => c.id === b.id)));
const file = `eval/.local/results-${set === 'holdout' ? 'holdout-' : ''}pass${pass}${only ? '-partial' : ''}.json`;
writeFileSync(file, JSON.stringify({pass, finished: new Date().toISOString(), halted, results}, null, 1));
out(`\n完了: ${results.length}/${todo.length} 件, 今回 $${(ledger.spent - startSpent).toFixed(5)}, ${MONTH} の累計 $${ledger.spent.toFixed(5)}（${ledger.calls} 回）${halted ? `, 停止理由: ${halted}` : ''} → ${file}`);
