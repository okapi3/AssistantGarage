// ホールドアウト（eval/holdout.mjs）の結果から指標別の報告書を作る。
// 使い方: node eval/report-holdout.mjs > docs/eval/<日付>-holdout.md
import {readFileSync} from 'node:fs';
import {holdout} from './holdout.mjs';
import {metricRows, score, total} from './metrics.mjs';

const {results} = JSON.parse(readFileSync('eval/.local/results-holdout-pass1.json', 'utf8'));
const byId = Object.fromEntries(results.map(r => [r.id, r]));
const calls = results.flatMap(r => r.calls);
const cost = calls.reduce((s, c) => s + c.cost, 0);
const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
const scored = holdout.map(c => ({c, r: byId[c.id], s: byId[c.id] && byId[c.id].calls.every(x => x.status === 'ok') ? score(c.gold, byId[c.id].view) : null}));

const lines = [];
const w = (...s) => lines.push(...s);
const week = ['日', '月', '火', '水', '木', '金', '土'];
const label = t => {
  const [, mo = '12', d = '22', hm] = t.match(/^(?:(\d{2})\/(\d{2}) )?(\d{2}:\d{2})$/);
  return `${mo}/${d}(${week[new Date(Date.UTC(2026, mo - 1, d)).getUTCDay()]}) ${hm}`;
};
const alias = c => { const o = []; for (const ph of c.phases) for (const [, x] of ph.msgs) if (!o.includes(x)) o.push(x); return x => `P${o.indexOf(x) + 1}`; };
const taskLine = t => `${t.key}「${t.title}」担当 ${t.assignee ?? 'なし'}・期限 ${t.due_date ?? 'なし'}${t.due_text ? `（原文「${t.due_text}」）` : ''}・${t.status}・${t.needs_confirmation ? '要確認' : '確定'}${t.commitment ? '' : '・未了承'}`;

w('# ホールドアウト評価（改善に使っていない新規シナリオ、架空データ）', '',
  `実施: 2026-12-25 ／ モデル: \`gpt-6-luna\`（精度改善後のプロンプトと検証） ／ ${holdout.length} 件・${calls.length} 回の呼び出し ／ ${'$' + cost.toFixed(4)} ／ 応答時間 平均 ${(avg(calls.map(c => c.ms)) / 1000).toFixed(2)} 秒`, '',
  '- 正解ラベルと指標の定義（`eval/holdout.mjs`、`eval/metrics.mjs`）は実行前にコミットし、結果を見て変えていない。',
  '- 1 回だけ実行した。件数が少ないので、1 件の違いで割合が大きく動く。',
  '- 「事実の現在値」は v0.3 で実装予定の機能の基準値。現状は古い事実を無効にする仕組みが無い。', '',
  '## 指標', '', '| 指標 | 値 |', '| --- | --- |', ...metricRows(total(scored.filter(x => x.s).map(x => x.s))).map(([k, v]) => `| ${k} | ${v} |`), '');

const areas = [...new Set(holdout.map(c => c.area))];
w('## 領域別', '', '| 領域 | 件数 | 指摘なし |', '| --- | --- | --- |',
  ...areas.map(a => { const xs = scored.filter(x => x.c.area === a); return `| ${a} | ${xs.length} | ${xs.filter(x => x.s && !x.s.issues.length).length} |`; }), '');

w('## 指摘の一覧', '', '| シナリオ | 指摘 |', '| --- | --- |',
  ...scored.filter(x => !x.s || x.s.issues.length).map(x => `| ${x.c.id} ${x.c.title} | ${x.s ? x.s.issues.join('。').replace(/\|/g, '｜') : 'API 呼び出し失敗'} |`), '');

w('## シナリオ別の会話と解析結果', '');
for (const {c, r, s} of scored) {
  const name = alias(c);
  w(`### ${c.id} ${c.title}（${c.area}）`, '', `判定: ${s && !s.issues.length ? '指摘なし' : 'NG'}`, '', `正解: ${c.expect}`, '', '会話:');
  c.phases.forEach((ph, i) => {
    for (const [t, x, text] of ph.msgs) w(`- ${label(t)} ${name(x)}（${x}）: ${text}`);
    w(`- ── ${label(ph.run)} に解析${c.phases.length > 1 ? `（${i + 1} 回目の呼び出し）` : ''} ──`);
  });
  if (!r) { w('', '結果: 未実行', ''); continue; }
  const v = r.view;
  w('', '結果:');
  if (v.summary) w(`- 要約: ${v.summary.topic} ／ ${v.summary.situation}`);
  w(`- タスク: ${v.tasks.length ? v.tasks.map(taskLine).join(' ／ ') : 'なし'}`);
  w(`- ボール: ${v.balls.length ? v.balls.map(b => `${b.holder ?? 'なし'}・${b.kind}「${b.about}」`).join(' ／ ') : 'なし'}`);
  if (v.facts.length) w(`- 事実: ${v.facts.map(f => `${f.kind}「${f.text}」${f.value ? `= ${f.value}` : ''}${f.needs_confirmation ? '（要確認）' : ''}`).join(' ／ ')}`);
  if (s?.issues.length) w(`- 指摘: ${s.issues.join('。')}`);
  w('');
}
process.stdout.write(lines.join('\n') + '\n');
