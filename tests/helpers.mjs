import {mock} from 'node:test';
import {fixture} from '../local.mjs';
import {runAnalysis} from '../src/core/scheduler.js';
export const MIN = 60000;
// テストの時計。実行時刻に依存しないよう Date を固定する（既定は 2026-12-22(火) 12:00 JST）。
export const NOW = Date.UTC(2026, 11, 22, 3, 0);
export function fixClock(at = NOW) {
  mock.timers.reset();
  mock.timers.enable({apis: ['Date'], now: at});
}
// 架空の LINE 形式の ID。外部 AI への送信内容に含まれないことを全テストで検査する。
export const GROUP = 'Cfake000000000000000000000000000g1';
export const USERS = ['A', 'B', 'C', 'D', 'E'].map((x, i) => `Ufake00000000000000000000000000${String(i + 1).padStart(2, '0')}`);
export const [A, B, C, D, E] = USERS;

export function aiFixture({pairedMinutesAgo = 6000, enabled = true} = {}) {
  const f = fixture();
  const {sql, env} = f;
  const now = Date.now();
  const started = now - pairedMinutesAgo * MIN;
  sql.prepare('INSERT INTO room(id,gid,started) VALUES(1,?,?)').run(GROUP, started);
  sql.prepare(`INSERT INTO conversations(channel,external_key,ai_enabled,created) VALUES('line',?,?,?)`).run(GROUP, enabled ? 1 : 0, started);
  if (enabled) { sql.exec(`UPDATE ai_settings SET value='1' WHERE key='enabled'`); env.AI_ENABLED = 'true'; }
  let seq = 0;
  const ids = [];
  const say = (minutesAgo, user, text, id) => {
    id ??= String(7000000000000 + ++seq);
    ids.push(id);
    return {type: 'message', mode: 'active', source: {type: 'group', groupId: GROUP, userId: user},
      message: {type: 'text', id, text}, timestamp: now - minutesAgo * MIN};
  };
  const unsend = (minutesAgo, id) => ({type: 'unsend', mode: 'active', source: {type: 'group', groupId: GROUP},
    unsend: {messageId: id}, timestamp: now - minutesAgo * MIN});
  const calls = [];
  const mock = responder => ({name: 'openai', analyze: async req => {
    calls.push(req);
    return typeof responder === 'function' ? responder(req, calls.length) : responder;
  }});
  const run = (provider, minutesAgo = 0) => runAnalysis(env, now - minutesAgo * MIN, {provider});
  const all = (s, ...p) => sql.prepare(s).all(...p);
  return {...f, now, say, unsend, ids, mock, run, calls, all};
}

export const usage = (input = 3000, output = 800) => ({input, cachedInput: 0, cacheWrite: 0, output, reasoning: 300});
export const ok = (data, u = usage()) => ({status: 'ok', data, usage: u, model: 'gpt-6-luna'});

// テストで書きやすい省略形から、スキーマどおりの AI 出力を組み立てる。
export function analysis(o = {}) {
  return {
    summary: {topic: 'テスト', situation: '状況', decided: [], unresolved: [], evidence: ['m1'], ...o.summary},
    balls: (o.balls ?? []).map(b => ({holder: null, kind: 'unclear', about: '対応', confidence: 0.9, evidence: ['m1'], ...b})),
    task_ops: (o.tasks ?? []).map(t => ({op: 'create', target: null, title: null, assignee: null, requester: null,
      due: {text: null, date: null, certainty: 'unknown'}, commitment: true, confidence: 0.9,
      needs_confirmation: false, evidence: ['m1'], ...t})),
    request_ops: (o.requests ?? []).map(r => ({op: 'create', target: null, title: null, requester: null, addressee: null,
      kind: 'task', confidence: 0.9, needs_confirmation: false, evidence: ['m1'], ...r})),
    facts: (o.facts ?? []).map(x => ({kind: 'decision', text: '事実', value: null, confidence: 0.9,
      needs_confirmation: false, evidence: ['m1'], ...x})),
    ignored: o.ignored ?? [],
    suspicious_instructions: o.suspicious ?? []
  };
}
