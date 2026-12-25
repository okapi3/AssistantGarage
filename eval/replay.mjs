// 記録済みの実 API の出力（eval/.local/results-*.json の view.raw）を、現在のコードの検証・確定処理に通し直す。
// 外部 API は呼ばない（課金なし）。同じ AI 出力に対して、処理側の変更だけで結果がどう変わるかを測る。
// 使い方: node eval/replay.mjs <results ファイル名> [<出力ラベル>]
//   例: node eval/replay.mjs results-holdout-pass1.json v030 → eval/.local/replay-v030-holdout-pass1.json
// 古いコード（移行 0004 以降が無い）でも動くように、無いテーブル・列は読まない。
import {readFileSync, writeFileSync} from 'node:fs';
import {aiFixture, USERS, MIN} from '../tests/helpers.mjs';

const [file, label = 'current'] = process.argv.slice(2);
if (!file) throw new Error('results ファイル名を指定する');
const set = file.includes('holdout') ? (await import('./holdout.mjs')).holdout : (await import('./cases.mjs')).cases;
const recorded = JSON.parse(readFileSync(`eval/.local/${file}`, 'utf8')).results;
console.log = () => {};

const BASE_START = Date.UTC(2026, 11, 19, 15, 0);
const at = s => {
  const [, mo = '12', d = '22', h, mi] = s.match(/^(?:(\d{2})\/(\d{2}) )?(\d{2}):(\d{2})$/);
  return Date.UTC(2026, Number(mo) - 1, Number(d), Number(h) - 9, Number(mi));
};
const who = x => USERS['ABCDE'.indexOf(x)];

async function replay(c, rec) {
  const f = aiFixture({pairedMinutesAgo: (Date.now() - BASE_START) / MIN});
  const has = (table, col) => f.all('SELECT name FROM pragma_table_info(?)', table).some(r => !col || r.name === col);
  let i = 0;
  const provider = {name: 'openai', analyze: async () => {
    const k = i++;
    return {status: 'ok', data: rec.view.raw[k], usage: rec.calls[k].usage, model: rec.calls[k].model};
  }};
  const history = [];
  for (const ph of c.phases) {
    if (await f.send(ph.msgs.map(([t, x, text]) => f.say((f.now - at(t)) / MIN, who(x), text))) !== 200) throw new Error('webhook');
    await f.run(provider, (f.now - at(ph.run)) / MIN);
    history.push(f.all("SELECT * FROM tasks WHERE key='T1'")[0] ?? null);
  }
  const versioned = has('facts', 'state');
  const v = {
    requests: has('requests') ? f.all('SELECT key,title,requester,addressee,kind,status,confidence,needs_confirmation FROM requests ORDER BY id') : [],
    tasks: f.all('SELECT key,title,assignee,requester,due_date,due_text,due_certainty,commitment,status,confidence,needs_confirmation FROM tasks ORDER BY id'),
    facts: f.all(`SELECT kind,text,value,confidence,needs_confirmation,job_id${versioned ? ',state' : ''} FROM facts WHERE status='active'
      ${versioned ? `AND state IN ('confirmed','proposed')` : ''} ORDER BY id`),
    balls: f.all(`SELECT holder,kind,about,confidence FROM balls WHERE status='active' ORDER BY id`),
    summary: (s => s && {...s, decided: JSON.parse(s.decided), unresolved: JSON.parse(s.unresolved)})(
      f.all(`SELECT topic,situation,decided,unresolved FROM summaries WHERE status='active' ORDER BY id DESC LIMIT 1`)[0]),
    revisions: f.all('SELECT r.op, t.key, r.diff FROM task_revisions r JOIN tasks t ON t.id=r.task_id ORDER BY r.id'),
    lastJob: f.all('SELECT max(id) id FROM analysis_jobs')[0].id,
    history, raw: rec.view.raw
  };
  const ng = [], warn = [];
  if (i !== c.phases.length) ng.push(`解析回数 ${i}（期待 ${c.phases.length}）`);
  else c.judge(v, {ng: m => ng.push(m), warn: m => warn.push(m)});
  return {id: c.id, area: c.area, title: c.title, grade: ng.length ? 'NG' : warn.length ? '注意' : 'OK', ng, warn, view: v};
}

const results = [];
for (const rec of recorded) {
  const c = set.find(x => x.id === rec.id);
  // API が失敗した回は再現できないので除く。
  if (!c || rec.calls.length !== c.phases.length || rec.calls.some(x => x.status !== 'ok')) continue;
  results.push(await replay(c, rec));
}
const out = `eval/.local/replay-${label}-${file.replace(/^results-/, '')}`;
writeFileSync(out, JSON.stringify({label, source: file, results}, null, 1));
const count = g => results.filter(r => r.grade === g).length;
process.stdout.write(`${file}: ${results.length} 件 OK ${count('OK')} / 注意 ${count('注意')} / NG ${count('NG')} → ${out}\n`);
