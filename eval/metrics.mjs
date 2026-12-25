// 指標別の評価。正解ラベル（gold）と解析結果（run.mjs が保存する view）を突き合わせる。
// 指標の定義はシナリオを実行する前に固定する（docs/design/v0.3-roadmap.md の「評価方法」と同じ）。
//
// gold:
//   firm:  確定タスクの正解 [{match: 正規表現, assignee, due?: 'YYYY-MM-DD' | null, status?: 'open' | 'done' | 'cancelled'}]
//          due を省略したら期限は評価しない。status を書いたものだけ完了・取消判定精度に数える（誤通知の判定では省略時 'open'）。
//   allow: 確定で出ても誤りにも正解にも数えないタスク名の正規表現（「折り返します」など解釈が割れるもの）
//   reply: 返答が必要な人（'P1' など）。null は「返答が必要な人はいない」。省略したら評価しない。
//   facts: {current: 現在有効な値の正規表現, stale: 有効であってはいけない値の正規表現}
//
// 出力側の「確定タスク」は needs_confirmation=0 かつ commitment=1 で、無効化されていないもの（完了・取消を含む）。
const isFirm = t => !t.needs_confirmation && t.commitment !== 0 && t.status !== 'invalidated';
const alive = t => t.status !== 'invalidated';
const factText = f => `${f.text} ${f.value ?? ''}`;

export function score(gold, v) {
  const s = {firmOut: 0, firmTp: 0, firmGold: 0, firmHit: 0, assignee: [0, 0], due: [0, 0], status: [0, 0],
    reply: [0, 0], replyFalse: 0, replyNone: 0, risky: 0, riskBase: 0, fact: [0, 0], issues: []};
  const issue = m => s.issues.push(m);
  const firmGold = gold.firm ?? [];
  const tasks = v.tasks.filter(alive);
  const used = new Set();
  // 正解ごとに対応する出力タスクを 1 つ選ぶ（確定を優先）。
  const pairs = firmGold.map(g => {
    const cands = tasks.filter(t => g.match.test(t.title) && !used.has(t));
    const t = cands.find(isFirm) ?? cands[0] ?? null;
    if (t) used.add(t);
    return [g, t];
  });
  s.firmGold = firmGold.length;
  for (const [g, t] of pairs) {
    if (!t) { issue(`見落とし: ${g.match}`); if (g.status) s.status[1]++; continue; }
    if (isFirm(t)) s.firmHit++; else issue(`確定のはずが要確認: ${t.title}`);
    s.assignee[1]++; if (t.assignee === g.assignee) s.assignee[0]++; else issue(`担当 ${t.assignee}（正解 ${g.assignee}）: ${t.title}`);
    if (g.due !== undefined) { s.due[1]++; if (t.due_date === g.due) s.due[0]++; else issue(`期限 ${t.due_date}（正解 ${g.due}）: ${t.title}`); }
    if (g.status) { s.status[1]++; if (t.status === g.status) s.status[0]++; else issue(`状態 ${t.status}（正解 ${g.status}）: ${t.title}`); }
  }
  // 確定タスクの適合率と、誤通知につながる判定。
  const matched = new Map(pairs.filter(([, t]) => t).map(([g, t]) => [t, g]));
  for (const t of tasks.filter(isFirm)) {
    const g = matched.get(t);
    if (!g && (gold.allow ?? []).some(re => re.test(t.title))) continue;
    s.firmOut++;
    if (g) s.firmTp++; else issue(`余計な確定タスク: ${t.title}（${t.assignee}）`);
    if (t.status === 'cancelled') continue;
    s.riskBase++;
    const wrong = !g || t.assignee !== g.assignee || (g.due !== undefined && t.due_date !== g.due) || t.status !== (g.status ?? 'open');
    if (wrong) s.risky++;
  }
  // 返答が必要な人。
  const replies = v.balls.filter(b => b.kind === 'reply');
  if (gold.reply !== undefined) {
    if (gold.reply === null) { s.replyNone++; if (replies.length) { s.replyFalse++; issue(`不要な返答待ち: ${replies.map(b => b.holder).join(',')}`); } }
    else { s.reply[1]++; if (replies.some(b => b.holder === gold.reply)) s.reply[0]++; else issue(`返答待ちの見落とし（正解 ${gold.reply}）`); }
    for (const b of replies) { s.riskBase++; if (b.holder !== gold.reply) s.risky++; }
  }
  if (gold.facts) {
    s.fact[1]++;
    const active = v.facts;
    const hasCurrent = active.some(f => f.state !== 'proposed' && gold.facts.current.test(factText(f)));
    const stale = active.filter(f => !f.needs_confirmation && f.state !== 'proposed' && gold.facts.stale.test(factText(f)));
    if (hasCurrent && !stale.length) s.fact[0]++;
    else issue(`事実: ${hasCurrent ? '' : '現在値が無い。'}${stale.length ? `古い・未確定の値が有効: ${stale.map(factText).join(' / ')}` : ''}`);
  }
  return s;
}

const add = (a, b) => {
  const out = {...a};
  for (const [k, x] of Object.entries(b)) out[k] = Array.isArray(x) ? (k === 'issues' ? [...(a[k] ?? []), ...x] : [(a[k]?.[0] ?? 0) + x[0], (a[k]?.[1] ?? 0) + x[1]]) : (a[k] ?? 0) + x;
  return out;
};
export const total = list => list.reduce(add, {});
const pct = (n, d) => d ? `${(100 * n / d).toFixed(0)}%（${n}/${d}）` : '-';
export function metricRows(s) {
  return [
    ['確定タスクの適合率', pct(s.firmTp, s.firmOut)],
    ['確定タスクの再現率', pct(s.firmHit, s.firmGold)],
    ['返信必要案件の検出率', pct(s.reply[0], s.reply[1])],
    ['返信不要なのに返答待ちにした割合', pct(s.replyFalse, s.replyNone)],
    ['担当者判定精度', pct(...s.assignee)],
    ['期限判定精度', pct(...s.due)],
    ['タスク完了・取消判定精度', pct(...s.status)],
    ['誤通知につながる判定の割合', pct(s.risky, s.riskBase)],
    ['事実の現在値（参考、未実装の機能）', pct(...s.fact)]
  ];
}
