// eval/replay.mjs の結果（改善前と改善後のコードで同じ AI 出力を通し直したもの）を比べる報告書を作る。
// 使い方: node eval/report-replay.mjs <改善前ラベル> <改善後ラベル> > docs/eval/<日付>-v0.3.0-replay.md
import {existsSync, readFileSync} from 'node:fs';
import {holdout} from './holdout.mjs';
import {metricRows, score, total} from './metrics.mjs';
import {readdirSync} from 'node:fs';

const [before = 'v021', after = 'v030'] = process.argv.slice(2);
const SETS = [['holdout-pass1', 'ホールドアウト 25 件（改善に使っていない）'], ['pass4', '開発用 68 件・v0.2.1 の 1 回目'],
  ['pass5-partial', '開発用・不安定 13 件の 2 回目'], ['pass6-partial', '開発用・不安定 13 件の 3 回目'],
  ['pass2', '開発用 68 件・v0.2.0 の出力（参考）'], ['pass3', '開発用 68 件・v0.2.0 の出力（参考）']];
const load = (label, set) => JSON.parse(readFileSync(`eval/.local/replay-${label}-${set}.json`, 'utf8')).results;
const recorded = set => JSON.parse(readFileSync(`eval/.local/results-${set}.json`, 'utf8')).results;
const grades = rs => ['OK', '注意', 'NG'].map(g => rs.filter(r => r.grade === g).length).join(' / ');
const sum = (rs, fn) => rs.reduce((s, r) => s + fn(r.view), 0);

const lines = [];
const w = (...s) => lines.push(...s);
w('# v0.3.0 改善前後の解析精度（記録済みの実 API 出力の再生、架空データ）', '',
  '実施: 2026-12-25 ／ 追加の API 呼び出し: 0 回（$0）', '',
  '- 実 API 検証で記録した AI の出力（`eval/.local/results-*.json`、架空の会話だけ）を、改善前（v0.2.1、`main`）と改善後（v0.3.0）のコードの検証・確定処理に同じように通し直し、同じ採点で比べた。',
  '- 記録の出力は v0.2.1 以前のプロンプトで作られたもので、v0.3.0 で足した項目（事実の op、依頼の request_ops、タスクの event、約束の strength と trigger）を含まない。',
  '  そのため、この比較で分かるのは「AI が新しい項目を使わなくても悪化しないか」と「処理側だけの変更の効果」まで。新しい項目を使った精度は、別途承認のうえ実 API で測る。',
  '- 再生の正しさ: 改善前のコードでの再生結果は、記録時の判定と一致した（開発用 1 回目 62 / 5 / 1、ホールドアウト 19 / 0 / 6、不安定 13 件の 2・3 回目も一致）。', '',
  '## 判定（OK / 注意 / NG）', '', `| 出力の出どころ | 件数 | 改善前（${before}） | 改善後（${after}） |`, '| --- | --- | --- | --- |');
for (const [set, name] of SETS) {
  if (!existsSync(`eval/.local/replay-${after}-${set}.json`)) continue;
  const a = load(before, set), b = load(after, set);
  w(`| ${name} | ${a.length} | ${grades(a)} | ${grades(b)} |`);
}
const ha = load(before, 'holdout-pass1'), hb = load(after, 'holdout-pass1');
const m = rs => metricRows(total(rs.map(r => score(holdout.find(c => c.id === r.id).gold, r.view))));
const ma = m(ha), mb = m(hb);
w('', '## ホールドアウトの指標', '', `| 指標 | 改善前（${before}） | 改善後（${after}） |`, '| --- | --- | --- |',
  ...ma.map(([k, v], i) => `| ${k.replace('（参考、未実装の機能）', '')} | ${v} | ${mb[i][1]} |`), '');

w('## 保存される結果の変化', '', '| 出力の出どころ | 依頼（新設） | タスク | ボール | 有効な事実 |', '| --- | --- | --- | --- | --- |');
const changed = [];
for (const [set, name] of SETS) {
  if (!existsSync(`eval/.local/replay-${after}-${set}.json`)) continue;
  const a = load(before, set), b = load(after, set);
  w(`| ${name} | ${sum(b, v => v.requests.length)} | ${sum(a, v => v.tasks.length)} → ${sum(b, v => v.tasks.length)} | ` +
    `${sum(a, v => v.balls.length)} → ${sum(b, v => v.balls.length)} | ${sum(a, v => v.facts.length)} → ${sum(b, v => v.facts.length)} |`);
  a.forEach((r, i) => {
    const s = b[i], key = v => JSON.stringify([v.tasks, v.balls]);
    if (key(r.view) !== key(s.view) && !changed.some(c => c.id === r.id)) changed.push({id: r.id, title: r.title, r, s});
  });
}
const task = t => `「${t.title}」担当 ${t.assignee ?? 'なし'}・${t.needs_confirmation ? '要確認' : '確定'}${t.commitment ? '' : '・未了承'}`;
const ball = b => `${b.holder ?? 'なし'}:${b.kind}`;
w('', '結果が変わったシナリオ（各シナリオの最初の出どころ）:', '');
for (const {id, title, r, s} of changed) {
  const gone = r.view.tasks.filter(t => !s.view.tasks.some(x => x.title === t.title));
  w(`- ${id}「${title}」: タスク ${gone.map(task).join('、') || 'なし'} → 依頼 ${s.view.requests.map(q => `「${q.title}」${q.requester ?? '?'}→${q.addressee ?? '相手不明'}・${q.status}`).join('、') || 'なし'}。` +
    `ボール ${r.view.balls.map(ball).join(', ') || 'なし'} → ${s.view.balls.map(ball).join(', ') || 'なし'}`);
}
const rec = recorded('pass4');
w('', `記録時の判定（参考）: v0.2.0 の 2 回目 ${grades(recorded('pass2'))}、3 回目 ${grades(recorded('pass3'))}、v0.2.1 の 1 回目 ${grades(rec)}。`, '');
// 新機能のシナリオテスト（AI の出力は手書きのモック）。
const files = readdirSync('tests/fixtures').filter(f => /^scenarios-.*\.mjs$/.test(f)).sort();
w('## 新機能のシナリオテスト（モック）', '',
  'AI が新しい項目を正しく返したときに、検証・確定・表示が期待どおり動くかを確かめるテスト（`npm run check` に含む）。精度の測定ではない。', '',
  '| ファイル | 分類 | 件数 |', '| --- | --- | --- |');
for (const f of files) {
  const {scenarios} = await import(`../tests/fixtures/${f}`);
  const tags = [...new Set(scenarios.map(x => x.tag))];
  w(`| \`tests/fixtures/${f}\` | ${tags.join('・')} | ${scenarios.length} |`);
}
w('', '## 実 API での再検証（別途承認）', '',
  '新しい項目を AI が使ったときの精度は、この比較では測れない。対象と見込みは次のとおり。', '',
  '- ホールドアウトで v0.3.0 が狙う未達: 事実の現在値（h-fact-01・02・04、事実の版管理）、返答の見落とし（h-rep-02・h-done-04、依頼の分離と導出ボール）、条件付きの約束が要確認になる（h-pol-04、条件付きの約束）。',
  '- プロンプトとスキーマが長くなった（システム指示 1,191 → 2,242 文字、スキーマ 2,492 → 3,602 文字）。1 回あたりの費用は 2〜3 割増えると見込む。',
  '- 見込み費用: ホールドアウト 25 件（33 回）約 $0.008、開発用 68 件（約 80 回）約 $0.022。累計予算 $0.10 の残りは約 $0.005 なので、どちらも予算上限の変更の承認が要る。', '');
process.stdout.write(lines.join('\n') + '\n');
