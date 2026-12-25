// AI の出力は Structured Outputs でも信用せず、ここで業務ルールに合わせて正規化する。
// 根拠の無い結果、存在しない参照、範囲外の値は捨てるか要確認に倒す。
const LOW_CONFIDENCE = 0.6;
// 時期をぼかす言い回し。AI が期限の原文を返さなくても、根拠の発言にあれば要確認にする。
const VAGUE = /落ち着(いたら|き次第)|そのうち|いつか|近いうちに?|手が(空いたら|空き次第)|余裕が(あれば|できたら)|時間が(あれば|できたら)|気が向いたら|機会があれば|暇な(とき|時)|多分|たぶん|かもしれ|行けたら/;
const text = (v, n) => typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null;
const list = (v, n, len) => Array.isArray(v) ? v.map(x => text(x, len)).filter(Boolean).slice(0, n) : [];
const oneOf = (v, allowed, fallback) => allowed.includes(v) ? v : fallback;
const confidence = v => typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().startsWith(v);

// 版で管理する事実の種類。決定・未決・要確認は従来どおり追加だけ。
export const VERSIONED = ['schedule', 'deadline', 'amount', 'place'];
const norm = s => String(s ?? '').replace(/\s+/g, '').toLowerCase();
// 確定の変更だけが現在値を置き換える。対象が分からない確定・却下は要確認に、確信の低い確定は提案に倒す。
function versioned(f, fact, openFacts) {
  const op = oneOf(f.op, ['assert', 'propose', 'confirm', 'reject', 'withdraw'], 'assert');
  const label = text(f.label, 80) ?? fact.text.slice(0, 80);
  let target = openFacts.some(s => s.key === f.target) ? f.target : null;
  if (!target && (op === 'assert' || op === 'propose'))
    target = openFacts.find(s => s.kind === fact.kind && norm(s.label) === norm(label))?.key ?? null;
  if (!target && op !== 'assert' && op !== 'propose')
    return {...fact, kind: 'to_confirm', needs_confirmation: true, confidence: Math.min(fact.confidence, LOW_CONFIDENCE),
      op: 'assert', target: null, label: null};
  const changes = target && (op === 'assert' || op === 'confirm');
  return {...fact, label, target, op: changes ? (fact.needs_confirmation ? 'propose' : 'confirm') : op};
}

export function validateAnalysis(out, ctx) {
  const {refs, aliases, openKeys} = ctx;
  const result = {summary: null, balls: [], tasks: [], requests: [], facts: [], ignored: [], suspicious: [], dropped: 0};
  if (!out || typeof out !== 'object') return {...result, dropped: 1};
  const evidence = v => [...new Set(Array.isArray(v) ? v.filter(r => refs.has(r)) : [])].slice(0, 20);
  const alias = v => aliases.has(v) ? v : null;
  const drop = () => { result.dropped++; return null; };

  const s = out.summary;
  if (s && typeof s === 'object' && text(s.topic, 120)) {
    const ev = evidence(s.evidence);
    result.summary = {topic: text(s.topic, 120), situation: text(s.situation, 400) ?? '',
      decided: list(s.decided, 10, 200), unresolved: list(s.unresolved, 10, 200),
      evidence: ev.length ? ev : [...refs.keys()].filter(r => r.startsWith('m'))};
  }

  for (const b of Array.isArray(out.balls) ? out.balls.slice(0, 10) : []) {
    const ev = evidence(b?.evidence), c = confidence(b?.confidence), about = text(b?.about, 200);
    if (!ev.length || c === null || !about) { drop(); continue; }
    let kind = oneOf(b.kind, ['reply', 'work', 'none', 'unclear'], 'unclear');
    const holder = alias(b.holder);
    if ((kind === 'reply' || kind === 'work') && (!holder || c < LOW_CONFIDENCE)) kind = 'unclear';
    result.balls.push({holder, kind, about, confidence: c, evidence: ev});
  }

  const toConfirm = (t, ev, c) => result.facts.push({kind: 'to_confirm',
    text: text(t.title, 120) ?? '既存タスクへの変更（対象不明）', value: null,
    confidence: Math.min(c, LOW_CONFIDENCE), needs_confirmation: true, evidence: ev});
  for (const t of Array.isArray(out.task_ops) ? out.task_ops.slice(0, 20) : []) {
    const ev = evidence(t?.evidence), c = confidence(t?.confidence);
    if (!ev.length || c === null) { drop(); continue; }
    const op = oneOf(t.op, ['create', 'update', 'complete', 'cancel'], null);
    if (!op) { drop(); continue; }
    const due = t.due && typeof t.due === 'object' ? t.due : {};
    const date = isDate(due.date) ? due.date : null;
    const certainty = date ? oneOf(due.certainty, ['explicit', 'inferred'], 'inferred') : 'unknown';
    const vague = (op === 'create' || op === 'update') && ev.some(r => VAGUE.test(refs.get(r)?.body ?? ''));
    const dueUnclear = !date && !!text(due.text, 60);
    const unsure = t.needs_confirmation === true || c < LOW_CONFIDENCE || vague || (op === 'create' && !alias(t.assignee));
    const task = {op, target: null, title: text(t.title, 120), assignee: alias(t.assignee), requester: alias(t.requester),
      dueDate: date, dueText: text(due.text, 60), certainty, commitment: t.commitment !== false, confidence: c,
      needsConfirmation: unsure || t.commitment === false || dueUnclear, evidence: ev};
    task.strength = oneOf(t.strength, ['firm', 'conditional', 'tentative', 'social'], 'firm');
    // 社交辞令はタスクにしない。件数だけ数える。
    if (op === 'create' && task.strength === 'social') { result.social = (result.social ?? 0) + 1; continue; }
    task.triggerText = task.strength === 'conditional' ? text(t.trigger, 80) : null;
    // 条件付きの約束は、条件が分かれば期限が無いことだけでは要確認にしない。条件が分からなければ要確認。
    if (task.triggerText) task.needsConfirmation = unsure || t.commitment === false;
    if (task.strength === 'tentative' || (task.strength === 'conditional' && !task.triggerText)) task.needsConfirmation = true;
    if (op === 'create' && !task.title) { drop(); continue; }
    task.event = oneOf(t.event, EVENTS, 'none');
    task.request = (ctx.openRequests ?? []).some(r => r.key === t.request) ? t.request : null;
    // 引き受けの有無（commitment）は作成のときだけの判断。変更・完了・取消では要確認の理由にしない。
    if (op !== 'create' && t.commitment === false) task.needsConfirmation = unsure || dueUnclear;
    // 作業完了・確認依頼・承認は段階だけを動かす。担当・依頼者・タスク名は書き換えない（確認する人を担当にしない）。
    if (op === 'update' && ['work_done', 'request_review', 'approve'].includes(task.event)) Object.assign(task, {title: null, assignee: null, requester: null});
    // 相手がまだ応じていない依頼はタスクにせず、返答待ちの依頼として扱う。
    // 依頼のあとに相手が発言していれば（「できたら」「多分」など）返答済みなので、要確認のタスクとして残す。
    if (op === 'create' && !task.commitment && !task.request && !replied(refs, task)) { result.requests.push(requestOf(task, unsure)); continue; }
    if (op === 'create') { result.tasks.push(task); continue; }
    if (!openKeys.has(t.target)) { toConfirm(t, ev, c); continue; }
    result.tasks.push({...task, target: t.target});
  }

  for (const r of Array.isArray(out.request_ops) ? out.request_ops.slice(0, 20) : []) {
    const ev = evidence(r?.evidence), c = confidence(r?.confidence);
    if (!ev.length || c === null) { drop(); continue; }
    const op = oneOf(r.op, ['create', 'accept', 'decline', 'answer', 'cancel'], null);
    if (!op) { drop(); continue; }
    const req = {op, target: null, title: text(r.title, 120), requester: alias(r.requester), addressee: alias(r.addressee),
      kind: oneOf(r.kind, ['task', 'question', 'confirmation'], 'task'), confidence: c,
      needsConfirmation: r.needs_confirmation === true || c < LOW_CONFIDENCE, evidence: ev};
    // 同じ解析で同じ相手が引き受けたタスクと根拠の発言が重なる依頼・応答は、そのタスクと重複するので記録しない。
    // 担当者の一致だけでは判定しない（同じ相手への別の依頼は残す）。
    const taken = result.tasks.some(t => t.op === 'create' && t.commitment && t.assignee && t.assignee === req.addressee
      && t.evidence.some(e => ev.includes(e)));
    if (taken && (op === 'create' || !r.target)) continue;
    if (op === 'create') { if (req.title) result.requests.push(req); else drop(); continue; }
    if (!(ctx.openRequests ?? []).some(x => x.key === r.target)) { toConfirm(r, ev, c); continue; }
    result.requests.push({...req, target: r.target});
  }

  for (const f of Array.isArray(out.facts) ? out.facts.slice(0, 20) : []) {
    const ev = evidence(f?.evidence), c = confidence(f?.confidence), body = text(f?.text, 200);
    if (!ev.length || c === null || !body) { drop(); continue; }
    const kind = oneOf(f.kind, ['schedule', 'deadline', 'amount', 'place', 'decision', 'undecided', 'to_confirm'], 'to_confirm');
    const fact = {kind, text: body, value: text(f.value, 100), confidence: c,
      needs_confirmation: f.needs_confirmation === true || c < LOW_CONFIDENCE || kind === 'to_confirm', evidence: ev};
    result.facts.push(VERSIONED.includes(kind) ? versioned(f, fact, ctx.openFacts ?? []) : {...fact, op: 'assert', target: null, label: null});
  }

  for (const i of Array.isArray(out.ignored) ? out.ignored.slice(0, 60) : [])
    if (refs.has(i?.ref)) result.ignored.push({ref: i.ref,
      reason: oneOf(i.reason, ['small_talk', 'joke', 'greeting', 'hypothetical', 'other'], 'other')});
  result.suspicious = evidence(out.suspicious_instructions);
  // 指示文と判定された発言だけを根拠にする結果は採用しない。
  const suspicious = new Set(result.suspicious);
  const clean = items => items.filter(x => x.evidence.some(r => !suspicious.has(r)) || (result.dropped++, false));
  result.balls = clean(result.balls); result.tasks = clean(result.tasks); result.facts = clean(result.facts);
  result.requests = clean(result.requests);
  return result;
}

// タスクの段階を進める出来事。
export const EVENTS = ['none', 'start', 'work_done', 'request_review', 'approve', 'reopen'];
const requestOf = (t, unsure) => ({op: 'create', target: null, title: t.title, requester: t.requester, addressee: t.assignee,
  kind: 'task', confidence: t.confidence, needsConfirmation: unsure, evidence: t.evidence});
const replied = (refs, t) => {
  if (!t.assignee) return false;
  const first = Math.min(...t.evidence.map(r => refs.get(r).sent));
  return [...refs.values()].some(m => m.from === t.assignee && m.sent >= first);
};
