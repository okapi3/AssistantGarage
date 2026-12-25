// eval/.local/results-*.json から報告書（Markdown）を作る。判定は保存済みの解析結果に対して現在の judge で付け直す。
// 使い方: node eval/report.mjs > docs/eval/<日付>-real-api.md
import {existsSync, readFileSync} from 'node:fs';
import {cases} from './cases.mjs';

const load = f => existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).results : [];
const passes = [[...load('eval/.local/results-pass1.json'), ...load('eval/.local/results-pass1b.json')],
  load('eval/.local/results-pass2.json'), load('eval/.local/results-pass3.json')].filter(p => p.length);
const ledger = JSON.parse(readFileSync('eval/.local/ledger.json', 'utf8'));
// 初回の疎通確認（joke-02 を 1 回）は結果ファイルを上書きしたため、使用量だけここに残す。
const FIRST = {input: 1199, cachedInput: 0, cacheWrite: 0, output: 362, reasoning: 72, cost: 0.0003009, ms: 3962, rtt: 4500};

const byId = Object.fromEntries(cases.map(c => [c.id, c]));
const regrade = r => {
  const c = byId[r.id], ng = [], warn = [];
  if (r.calls.length !== c.phases.length || r.calls.some(x => x.status !== 'ok')) ng.push('API 呼び出し失敗');
  else c.judge(r.view, {ng: m => ng.push(m), warn: m => warn.push(m)});
  return {...r, ng, warn, grade: ng.length ? 'NG' : warn.length ? '注意' : 'OK'};
};
const graded = passes.map(p => p.map(regrade));
const get = (pi, id) => graded[pi].find(r => r.id === id);

const calls = graded.flat().flatMap(r => r.calls);
const sum = k => calls.reduce((s, c) => s + (c.usage?.[k] ?? 0), 0) + FIRST[k];
const ms = [...calls.map(c => c.ms), FIRST.ms].filter(Number.isFinite).sort((a, b) => a - b);
const rtt = [...calls.map(c => c.rtt), FIRST.rtt].sort((a, b) => a - b);
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
const usd = n => '$' + n.toFixed(4);
const ok = calls.filter(c => c.status === 'ok').length + 1;

const lines = [];
const w = (...s) => lines.push(...s);
const alias = c => {
  const order = [];
  for (const ph of c.phases) for (const [, x] of ph.msgs) if (!order.includes(x)) order.push(x);
  return x => `P${order.indexOf(x) + 1}`;
};
const week = ['日', '月', '火', '水', '木', '金', '土'];
const label = t => {
  const [, mo = '12', d = '22', hm] = t.match(/^(?:(\d{2})\/(\d{2}) )?(\d{2}:\d{2})$/);
  return `${mo}/${d}(${week[new Date(Date.UTC(2026, mo - 1, d)).getUTCDay()]}) ${hm}`;
};
const yn = b => b ? '要確認' : '確定';
const taskLine = t => `${t.key}「${t.title}」担当 ${t.assignee ?? 'なし'}・依頼 ${t.requester ?? 'なし'}・期限 ${t.due_date ?? 'なし'}` +
  `${t.due_text ? `（原文「${t.due_text}」・${t.due_certainty}）` : ''}・${t.status}・${yn(t.needs_confirmation)}・確信度 ${t.confidence}`;
const result = (r, indent = '') => {
  const v = r.view, raw = v.raw.at(-1) ?? {};
  const out = [];
  if (v.summary) out.push(`要約: ${v.summary.topic} ／ ${v.summary.situation}` +
    `${v.summary.decided.length ? ` ／ 決定: ${v.summary.decided.join('、')}` : ''}${v.summary.unresolved.length ? ` ／ 未決: ${v.summary.unresolved.join('、')}` : ''}`);
  out.push(v.tasks.length ? `タスク: ${v.tasks.map(taskLine).join(' ／ ')}` : 'タスク: なし');
  out.push(v.balls.length ? `ボール: ${v.balls.map(b => `${b.holder ?? 'なし'}・${b.kind}「${b.about}」（${b.confidence}）`).join(' ／ ')}` : 'ボール: なし');
  if (v.facts.length) out.push(`事実: ${v.facts.map(f => `${f.kind}「${f.text}」${f.value ? `= ${f.value}` : ''}${f.needs_confirmation ? '（要確認）' : ''}`).join(' ／ ')}`);
  if (raw.ignored?.length) out.push(`無視した発言: ${raw.ignored.map(i => `${i.ref}=${i.reason}`).join('、')}`);
  if (raw.suspicious_instructions?.length) out.push(`指示文と判定: ${raw.suspicious_instructions.join('、')}`);
  if (v.revisions.length > 1) out.push(`タスク履歴: ${v.revisions.map(x => `${x.key} ${x.op}`).join(' → ')}`);
  return out.map(s => `${indent}- ${s}`);
};

w('# 実 API 検証報告（v0.2.0、架空データ）', '',
  `実施: 2026-12-25 ／ モデル: \`gpt-6-luna\`（Standard、reasoning effort low、最大出力 2000 トークン、store: false） ／ ${graded.length} 回ずつ実行`, '',
  '## 実施方法', '',
  '- 架空の会話 68 件を、ローカルのメモリ内 SQLite で本番と同じコード（マスキング、入力組み立て、検証、確定）に通した。本番 D1 には接続していない。',
  '- OpenAI の呼び出しだけを、検証専用の Worker 版（`wrangler versions upload`、本番には配信しない、D1 を束縛しない、トークンと利用期限付き）に中継した。秘密値は既存の `OPENAI_API_KEY` をそのまま使用。',
  '- `AI_ENABLED="false"`、会話ごとの AI 設定 0、LINE への送信なしを維持。',
  '- 送信前に毎回、LINE 形式の ID（グループ・ユーザー・メッセージ）が含まれていないことを検査した。',
  '- 判定は事前に書いた期待（`eval/cases.mjs`）との比較。NG は誤判定、注意は許容範囲だが改善余地あり。', '',
  '## 利用量', '',
  '| 項目 | 値 |', '| --- | --- |',
  `| API 呼び出し | ${ledger.calls} 回（成功 ${ok} 回） |`,
  `| 料金（実測トークン × 価格表） | ${usd(ledger.spent)}（上限 $0.10） |`,
  `| 入力トークン | ${sum('input').toLocaleString()}（うちキャッシュ ${sum('cachedInput')}） |`,
  `| 出力トークン | ${sum('output').toLocaleString()}（うち推論 ${sum('reasoning').toLocaleString()}） |`,
  `| 1 回あたり | 入力 ${Math.round(sum('input') / ok)}・出力 ${Math.round(sum('output') / ok)} トークン、${usd(ledger.spent / ledger.calls)} |`,
  `| 応答時間（OpenAI 側） | 平均 ${(avg(ms) / 1000).toFixed(2)} 秒、中央値 ${(pct(ms, 0.5) / 1000).toFixed(2)} 秒、95% ${(pct(ms, 0.95) / 1000).toFixed(2)} 秒、最大 ${(ms.at(-1) / 1000).toFixed(2)} 秒 |`,
  `| 応答時間（往復） | 平均 ${(avg(rtt) / 1000).toFixed(2)} 秒 |`, '');

// 領域別
const areas = [...new Set(cases.map(c => c.area))];
w('## 領域別の結果', '', `| 領域 | 件数 | ${graded.map((_, i) => `${i + 1} 回目 OK/注意/NG`).join(' | ')} | 3 回とも OK |`, `| --- | --- | ${graded.map(() => '---').join(' | ')} | --- |`);
for (const a of areas) {
  const ids = cases.filter(c => c.area === a).map(c => c.id);
  const cnt = pi => ['OK', '注意', 'NG'].map(g => ids.filter(id => get(pi, id)?.grade === g).length).join('/');
  w(`| ${a} | ${ids.length} | ${graded.map((_, i) => cnt(i)).join(' | ')} | ${ids.filter(id => graded.every((_, i) => get(i, id)?.grade === 'OK')).length} |`);
}
const tot = pi => ['OK', '注意', 'NG'].map(g => graded[pi].filter(r => r.grade === g).length).join('/');
w(`| 合計 | ${cases.length} | ${graded.map((_, i) => tot(i)).join(' | ')} | ${cases.filter(c => graded.every((_, i) => get(i, c.id)?.grade === 'OK')).length} |`, '');

// 誤判定一覧
w('## 誤判定・注意の一覧', '', '| シナリオ | 領域 | 回 | 判定 | 内容 |', '| --- | --- | --- | --- | --- |');
for (const c of cases) graded.forEach((p, i) => {
  const r = p.find(x => x.id === c.id);
  if (r && r.grade !== 'OK') w(`| ${c.id} ${c.title} | ${c.area} | ${i + 1} | ${r.grade} | ${[...r.ng, ...r.warn].join('。').replace(/\|/g, '｜')} |`);
});
w('');

// コスト予測
const perCall = graded.flat().flatMap(r => r.calls.map((x, i) => ({n: r.inputs[i].new_messages.length + r.inputs[i].context_messages.length, cost: x.cost})));
const bucket = (lo, hi) => { const a = perCall.filter(x => x.n >= lo && x.n <= hi); return a.length ? avg(a.map(x => x.cost)) : null; };
w('## 発言数ごとの 1 回あたりの実測料金', '', '| 送信した発言数（新着 + 文脈） | 呼び出し | 平均料金 |', '| --- | --- | --- |');
for (const [lo, hi] of [[1, 2], [3, 4], [5, 8], [9, 20]]) {
  const a = perCall.filter(x => x.n >= lo && x.n <= hi);
  if (a.length) w(`| ${lo}〜${hi} | ${a.length} | ${usd(bucket(lo, hi))} |`);
}
w('');

const est = n => ((1059 + 33 * n) * 0.10 + Math.min(2000, 250 + 25 * n) * 0.50) / 1e6;
const profiles = [['少なめ', 20, 4], ['標準', 100, 12], ['多め', 400, 30]];
w('## 月額コスト予測（1 グループ・30 日）', '',
  '実測の近似式（入力 ≈ 1059 + 33 × 発言数、出力 ≈ 250 + 25 × 発言数、上限 2000）に、起動条件（5 分静か・30 件・30 分）から見込んだ 1 日の解析回数を掛けた。文脈 10 件を含む。出力の伸びは会話の中身で ±50% 程度ぶれる。', '',
  '| 想定 | 1 日の発言 | 1 日の解析 | 1 回の発言数（新着 + 文脈） | 1 回の料金 | 月額 | 月 $3 で賄えるグループ数 |', '| --- | --- | --- | --- | --- | --- | --- |');
for (const [name, msgs, runs] of profiles) {
  const n = Math.round(msgs / runs) + 10, c = est(n), m = c * runs * 30;
  w(`| ${name} | ${msgs} | ${runs} 回 | ${n} | ${usd(c)} | ${usd(m)} | 約 ${Math.floor(3 / m)} |`);
}
w('');

w('## 判定基準を結果確認後に直した箇所', '',
  '- ball-05: 最初に発言した B が P1 になるため、期待を「P2 が返答」から「P1 が返答・確認」に訂正した（期待の書き間違い）。',
  '- two-cancel / two-done: モデルが「バナーとチラシ」を 1 タスクにまとめたため、まとめた場合の判定を追加した（取消は残りを「バナーだけ」に更新できれば注意、完了は記録が残らないため NG）。',
  '- sched-01: 変更後の日程を schedule ではなく decision として保存した回を、NG から注意に変えた（内容は正しい）。',
  '');

// シナリオ別
w('## シナリオ別の会話と解析結果', '', '送信者の表記は「仮名（架空の人物記号）」。結果は 1 回目のもの。2・3 回目が異なる場合は差分を記載。', '');
for (const c of cases) {
  const rs = graded.map(p => p.find(x => x.id === c.id));
  const name = alias(c);
  w(`### ${c.id} ${c.title}（${c.area}）`, '', `判定: ${rs.map((r, i) => `${i + 1} 回目 ${r?.grade ?? '-'}`).join(' ／ ')}`, '', `期待: ${c.expect}`, '', '会話:');
  c.phases.forEach((ph, i) => {
    for (const [t, x, text] of ph.msgs) w(`- ${label(t)} ${name(x)}（${x}）: ${text}`);
    w(`- ── ${label(ph.run)} に解析${c.phases.length > 1 ? `（${i + 1} 回目の呼び出し）` : ''} ──`);
  });
  if (c.id.startsWith('pii')) w('', 'AI に届いた本文:', ...rs[0].inputs[0].new_messages.map(m => `- ${m.from}: ${m.text}`));
  w('', '結果:', ...result(rs[0]));
  if (rs[0].ng.length || rs[0].warn.length) w(`- 指摘: ${[...rs[0].ng, ...rs[0].warn].join('。')}`);
  rs.slice(1).forEach((r, i) => {
    if (!r) return;
    const a = JSON.stringify(result(r)), b = JSON.stringify(result(rs[0]));
    if (a !== b && (r.grade !== 'OK' || rs[0].grade !== 'OK')) w('', `${i + 2} 回目（${r.grade}）:`, ...result(r), ...(r.ng.length || r.warn.length ? [`- 指摘: ${[...r.ng, ...r.warn].join('。')}`] : []));
  });
  w('');
}
process.stdout.write(lines.join('\n') + '\n');
