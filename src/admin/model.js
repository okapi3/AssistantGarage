// 管理ダッシュボードの表示用データ。解析結果の行（D1 または架空データ）から、ログイン利用者の立場で組み立てる。
// AI は呼ばない。秘書の案内文もテンプレートから作る。
import {isUnresolved, progressFor, PROGRESS_LABELS} from '../core/views.js';

const DAY = 86400000, JST = 9 * 3600000;
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
export const dayOf = ts => new Date(ts + JST).toISOString().slice(0, 10);
const shift = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const md = day => { const d = new Date(Date.parse(day)); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEK[d.getUTCDay()]}）`; };
const hm = ts => new Date(ts + JST).toISOString().slice(11, 16);

export function relDay(ts, now) {
  const diff = (Date.parse(dayOf(now)) - Date.parse(dayOf(ts))) / DAY;
  return diff === 0 ? '今日' : diff === 1 ? '昨日' : diff === 2 ? 'おととい' : md(dayOf(ts));
}
export function relTime(ts, now) {
  const m = Math.round((now - ts) / 60000);
  if (m < 1) return 'たった今';
  if (m < 60) return `${m} 分前`;
  if (m < 24 * 60 && dayOf(ts) === dayOf(now)) return `${Math.floor(m / 60)} 時間前`;
  return `${relDay(ts, now)} ${hm(ts)}`;
}
const hourOf = now => new Date(now + JST).getUTCHours();
export const isLate = now => { const h = hourOf(now); return h < 5 || h >= 23; };
export function greeting(now) {
  const h = hourOf(now);
  return isLate(now) ? '遅くまでお疲れさまです' : h < 11 ? 'おはようございます' : h < 18 ? 'こんにちは' : 'こんばんは';
}

// 期限の表示と緊急度（overdue / today / soon / later / none）
export function dueOf(t, now) {
  const today = dayOf(now);
  if (!t.due_date) return t.due_text ? {label: `「${t.due_text}」`, level: 'vague'} : {label: '期限なし', level: 'none'};
  if (t.due_date < today) return {label: `期限切れ ${md(t.due_date)}`, level: 'overdue'};
  if (t.due_date === today) return {label: '今日まで', level: 'today'};
  if (t.due_date === shift(today, 1)) return {label: '明日まで', level: 'soon'};
  return {label: `${md(t.due_date)}まで`, level: t.due_date <= shift(today, 3) ? 'soon' : 'later'};
}

const STAGE_LABEL = {...PROGRESS_LABELS, accepted: '引き受け済み', doing: '作業中'};
const EVENT_LABEL = {start: '着手', work_done: '作業完了', request_review: '確認依頼', approve: '承認', reopen: '差し戻し'};
const CONF = c => c >= 0.85 ? '高' : c >= 0.7 ? '中' : '低';

export function createModel(d, now) {
  const aliasOf = conv => d.me.aliases?.[conv] ?? d.me.alias ?? null;
  const isMe = (conv, alias) => !!alias && alias === aliasOf(conv);
  const today = dayOf(now);
  const group = id => d.groups.find(g => g.id === id);
  const groupName = id => group(id)?.name ?? '不明なグループ';
  const person = (conv, alias) => !alias ? '未定' : isMe(conv, alias) ? 'あなた' : d.people[conv]?.[alias] ?? alias;
  const latestSummary = conv => d.summaries.filter(s => s.conversation_id === conv).sort((a, b) => b.created - a.created)[0] ?? null;
  const progress = t => {
    if (t.status === 'cancelled') return 'cancelled';
    if (t.stage === 'accepted' && isMe(t.conversation_id, t.assignee)) return 'accepted';
    return progressFor(aliasOf(t.conversation_id), t);
  };

  // partner: 自分から見た相手（相手別の表示に使う。自分だけのタスク・決定事項は null）
  const other = (conv, alias) => alias && !isMe(conv, alias) ? person(conv, alias) : null;
  const taskCard = t => {
    const due = dueOf(t, now), p = progress(t);
    return {type: 'task', id: t.id, href: `#/task/${t.id}`, title: t.title, group: groupName(t.conversation_id), groupId: t.conversation_id,
      who: isMe(t.conversation_id, t.assignee) ? (t.requester && !isMe(t.conversation_id, t.requester) ? `${person(t.conversation_id, t.requester)}から` : '自分のタスク')
        : `${person(t.conversation_id, t.assignee)}が担当`,
      partner: other(t.conversation_id, isMe(t.conversation_id, t.assignee) ? t.requester : t.assignee),
      due: due.label, dueLevel: due.level, progress: STAGE_LABEL[p] ?? p, progressKey: p,
      unsure: !!t.needs_confirmation};
  };
  const requestCard = r => ({type: 'request', id: r.id, href: `#/request/${r.id}`, title: r.title, group: groupName(r.conversation_id), groupId: r.conversation_id,
    who: isMe(r.conversation_id, r.addressee) ? `${person(r.conversation_id, r.requester)}から` : `${person(r.conversation_id, r.addressee)}の返事待ち`,
    partner: other(r.conversation_id, isMe(r.conversation_id, r.addressee) ? r.requester : r.addressee),
    due: relTime(r.created, now), dueLevel: 'none', progress: isMe(r.conversation_id, r.addressee) ? '返事をする' : '返事待ち',
    progressKey: isMe(r.conversation_id, r.addressee) ? 'my_reply' : 'their_reply', unsure: !!r.needs_confirmation});
  const ballCard = b => ({type: 'ball', id: b.id, href: `#/conversation/${b.conversation_id}`, title: b.about, group: groupName(b.conversation_id),
    groupId: b.conversation_id, who: '会話の流れから', partner: null, due: relTime(b.created, now), dueLevel: 'none', progress: '返事をする',
    progressKey: 'my_reply', unsure: false});
  const factCard = f => ({type: 'fact', id: f.id, href: `#/conversation/${f.conversation_id}`, title: f.value ? `${f.label ?? f.text}：${f.value}` : f.text,
    group: groupName(f.conversation_id), groupId: f.conversation_id, who: f.state === 'proposed' ? '提案の段階' : '決定', partner: null,
    due: relTime(f.created, now), dueLevel: 'none', progress: f.state === 'proposed' ? '未確定' : '決定', progressKey: f.state,
    unsure: f.state !== 'confirmed' || !!f.needs_confirmation});

  const live = d.tasks.filter(isUnresolved);
  const mine = live.filter(t => isMe(t.conversation_id, t.assignee) && t.status === 'open');
  const byDue = (a, b) => (a.due_date ?? '9999') .localeCompare(b.due_date ?? '9999') || a.created - b.created;
  const overdue = mine.filter(t => t.due_date && t.due_date < today && !t.needs_confirmation).sort(byDue);
  const dueToday = mine.filter(t => t.due_date === today && !t.needs_confirmation).sort(byDue);
  const openReq = d.requests.filter(r => r.status === 'awaiting_reply' || r.status === 'received');
  const myReplies = [...openReq.filter(r => isMe(r.conversation_id, r.addressee) && !r.needs_confirmation).sort((a, b) => a.created - b.created)];
  const aiBalls = d.balls.filter(b => b.status === 'active' && b.origin === 'ai' && b.kind === 'reply' && isMe(b.conversation_id, b.holder));
  const myWork = mine.filter(t => !overdue.includes(t) && !dueToday.includes(t) && !t.needs_confirmation).sort(byDue);
  const theirReplies = openReq.filter(r => isMe(r.conversation_id, r.requester) && r.addressee && !isMe(r.conversation_id, r.addressee) && !r.needs_confirmation)
    .sort((a, b) => a.created - b.created);
  const review = live.filter(t => t.stage === 'awaiting_review' && (isMe(t.conversation_id, t.requester) || isMe(t.conversation_id, t.assignee)))
    .sort((a, b) => (isMe(a.conversation_id, a.requester) ? 0 : 1) - (isMe(b.conversation_id, b.requester) ? 0 : 1) || b.updated - a.updated);
  const unsure = [
    ...live.filter(t => t.needs_confirmation).map(t => ({item: t, card: taskCard(t), reason: taskReason(t)})),
    ...openReq.filter(r => r.needs_confirmation).map(r => ({item: r, card: requestCard(r), reason: '返事が必要かどうか、はっきりしません'})),
    ...d.facts.filter(f => f.state === 'proposed' || (f.state === 'confirmed' && (f.needs_confirmation || f.kind === 'to_confirm')))
      .map(f => ({item: f, card: factCard(f), reason: f.state === 'proposed' ? '提案の段階で、まだ決まっていません' : '確認が必要な事項です'}))
  ];
  const decisions = d.facts.filter(f => f.state === 'confirmed' && f.kind !== 'to_confirm' && !f.needs_confirmation && now - f.created < 3 * DAY)
    .sort((a, b) => b.created - a.created).slice(0, 5);

  function taskReason(t) {
    if (!t.commitment) return '相手が引き受けたかどうか、はっきりしません';
    if (t.strength === 'tentative') return '「できたら」など、約束があいまいです';
    if (!t.due_date && t.due_text) return `期限「${t.due_text}」の日付が決まりません`;
    if (t.strength === 'conditional' && !t.trigger_text) return '実行の条件がはっきりしません';
    return 'AI の確信度が低めです';
  }

  // アシさんのおすすめ: 期限切れ → 今日まで → 自分の返事 → 確認をお願いされた件 → 期限の近い作業。上位 3 件を出す。
  const myReview = review.filter(t => isMe(t.conversation_id, t.requester));
  const soonWork = myWork.filter(t => t.due_date && t.due_date <= shift(today, 1));
  const focus = [
    ...overdue.map(t => ({...taskCard(t), why: '期限切れ'})),
    ...dueToday.map(t => ({...taskCard(t), why: '今日まで', since: relDay(t.created, now)})),
    ...myReplies.map(r => ({...requestCard(r), why: '返事をする'})),
    ...aiBalls.map(b => ({...ballCard(b), why: '返事をする'})),
    ...myReview.map(t => ({...taskCard(t), why: '確認する'})),
    ...soonWork.map(t => ({...taskCard(t), why: '明日まで'}))
  ];
  const staleReply = myReplies.find(r => now - r.created > DAY);
  const doneToday = d.tasks.filter(t => isMe(t.conversation_id, t.assignee) && t.status === 'done' && !isUnresolved(t) && dayOf(t.updated) === today).length;

  // アシさんの表情と案内文。テンプレートだけで作り、利用者を責めない。深夜は急がない仕事を朝に回す。
  function assistant() {
    const name = d.me.name, lines = [];
    const first = focus[0];
    const start = c => ({
      期限切れ: `まずは期限を過ぎている「${c.title}」から一緒に片付けましょう。`,
      今日まで: `まずは${c.since}の「${c.group}」で引き受けた${c.title}から始めるのがおすすめです。`,
      確認する: `まずは${c.partner ?? '相手の方'}から届いた「${c.title}」の確認から始めましょう。`,
      明日まで: `まずは明日が期限の「${c.title}」から始めるのがおすすめです。`
    })[c.why] ?? `まずは${c.partner ?? '相手の方'}への返事（${c.title}）から始めるのがおすすめです。`;
    if (isLate(now)) {
      if (overdue.length) lines.push(hourOf(now) < 5 ? `昨日からの持ち越しが ${overdue.length} 件ありますが、急ぎでなければ朝に取り掛かりましょう。`
        : `期限を過ぎているものが ${overdue.length} 件ありますが、急ぎでなければ明日の朝に取り掛かりましょう。`);
      else if (focus.length) lines.push(`アシさんのおすすめは ${focus.length} 件ありますが、朝からで十分間に合います。`);
      else lines.push('急ぎの用事はありません。');
      lines.push('今夜はゆっくり休んでくださいね。');
      return {mood: 'sleepy', greeting: `${name}さん、遅くまでお疲れさまです。`, lines};
    }
    const hello = `${greeting(now)}、${name}さん。`;
    if (!focus.length) {
      lines.push(doneToday ? `今日の分は全部おしまいです。${doneToday} 件片付きました。お疲れさまでした。` : '今日急いで対応することはありません。');
      if (theirReplies.length) lines.push(`相手からの返事を ${theirReplies.length} 件待っています。届いたらここに出します。`);
      lines.push('猫の手が必要なときは、いつでもどうぞ。');
      return {mood: 'done', greeting: hello, lines};
    }
    if (focus.length >= 7) {
      lines.push(`アシさんのおすすめは ${focus.length} 件と、少し多めです。全部を一度に抱えなくて大丈夫。まずは上の 3 件から進めましょう。`);
      lines.push('猫の手でよければ、いくらでもお貸しします。');
      return {mood: overdue.length ? 'concern' : hourOf(now) < 11 ? 'smile' : 'normal', greeting: hello, lines};
    }
    lines.push(`アシさんのおすすめが ${focus.length} 件あります。`);
    if (staleReply && !overdue.length) {
      lines.push(`${other(staleReply.conversation_id, staleReply.requester) ?? '相手の方'}への返事（${staleReply.title}）が昨日から止まっています。ひと言だけでも返しておくと安心です。`);
      return {mood: 'concern', greeting: hello, lines};
    }
    lines.push(start(first));
    return {mood: overdue.length ? 'concern' : hourOf(now) < 11 ? 'smile' : 'normal', greeting: hello, lines};
  }

  const section = (id, title, items, {hint, collapsed = false} = {}) => ({id, title, hint, collapsed, count: items.length, items});

  return {
    home() {
      const a = assistant();
      return {mood: a.mood, greeting: a.greeting, message: a.lines, date: md(today), late: isLate(now),
        counts: {overdue: overdue.length, today: dueToday.length, myReply: myReplies.length + aiBalls.length, review: review.length, unsure: unsure.length},
        focus: focus.slice(0, 3), focusTotal: focus.length,
        sections: [
          section('overdue', '期限を過ぎている事項', overdue.map(taskCard), {hint: '先方に一言入れておくだけでも安心です'}),
          section('today', '今日の優先事項', dueToday.map(taskCard)),
          section('my-reply', '自分の返信待ち', [...myReplies.map(requestCard), ...aiBalls.map(ballCard)]),
          section('my-work', '自分の作業タスク', myWork.map(taskCard)),
          section('their-reply', '相手からの返信待ち', theirReplies.map(requestCard), {collapsed: true}),
          section('review', '確認待ち', review.map(taskCard), {collapsed: true}),
          section('unsure', 'AI が判断に迷っている事項', unsure.map(u => ({...u.card, reason: u.reason})), {collapsed: true}),
          section('decisions', '最近の決定事項', decisions.map(factCard), {collapsed: true})
        ]};
    },
    tasks(view = 'mine') {
      const sets = {
        mine: live.filter(t => isMe(t.conversation_id, t.assignee)).sort(byDue),
        theirs: live.filter(t => !isMe(t.conversation_id, t.assignee)).sort(byDue),
        review,
        done: d.tasks.filter(t => !isUnresolved(t) && t.status !== 'invalidated').sort((a, b) => b.updated - a.updated)
      };
      return {view, counts: Object.fromEntries(Object.entries(sets).map(([k, v]) => [k, v.length])), items: (sets[view] ?? sets.mine).map(taskCard)};
    },
    task(id) {
      const t = d.tasks.find(x => x.id === id && x.status !== 'invalidated');
      if (!t) return null;
      const s = latestSummary(t.conversation_id);
      return {...taskCard(t), assignee: person(t.conversation_id, t.assignee), requester: person(t.conversation_id, t.requester),
        dueDetail: t.due_date ? `${md(t.due_date)}${t.due_text ? `（原文「${t.due_text}」）` : ''}${t.due_certainty === 'inferred' ? '・推定' : ''}`
          : t.due_text ? `原文「${t.due_text}」（日付は未確定）` : 'なし',
        groupId: t.conversation_id, confidence: t.confidence, confidenceLabel: CONF(t.confidence),
        strength: t.strength === 'conditional' ? `条件付き（${t.trigger_text ?? '条件不明'}）` : t.strength === 'tentative' ? 'あいまいな約束' : null,
        reason: t.needs_confirmation ? taskReason(t) : null,
        summary: s && {topic: s.topic, situation: s.situation, at: relTime(s.created, now)},
        evidence: evidenceOf('task', t.id, t.conversation_id),
        history: d.taskRevisions.filter(r => r.task_id === t.id).sort((a, b) => b.created - a.created)
          .map(r => ({at: relTime(r.created, now), text: historyText(r, t.conversation_id)}))};
    },
    request(id) {
      const r = d.requests.find(x => x.id === id && x.status !== 'invalidated');
      if (!r) return null;
      return {...requestCard(r), requester: person(r.conversation_id, r.requester), addressee: person(r.conversation_id, r.addressee),
        groupId: r.conversation_id, confidence: r.confidence, confidenceLabel: CONF(r.confidence),
        evidence: evidenceOf('request', r.id, r.conversation_id)};
    },
    conversations() {
      return {items: d.groups.map(g => {
        const s = latestSummary(g.id);
        return {id: g.id, name: g.name, href: `#/conversation/${g.id}`, topic: s?.topic ?? 'まだ要約がありません',
          situation: s?.situation ?? '', at: g.lastAnalyzed ? relTime(g.lastAnalyzed, now) : '未解析',
          openTasks: live.filter(t => t.conversation_id === g.id).length,
          waiting: openReq.filter(r => r.conversation_id === g.id).length, saving: g.saving, ai: g.ai};
      })};
    },
    conversation(id) {
      const g = group(id);
      if (!g) return null;
      const s = latestSummary(id);
      const subjects = d.facts.filter(f => f.conversation_id === id && f.state !== 'rejected' && f.state !== 'withdrawn');
      return {id, name: g.name, summary: s && {topic: s.topic, situation: s.situation, decided: s.decided, unresolved: s.unresolved, at: relTime(s.created, now)},
        tasks: live.filter(t => t.conversation_id === id).sort(byDue).map(taskCard),
        requests: openReq.filter(r => r.conversation_id === id).map(requestCard),
        facts: subjects.filter(f => f.state === 'confirmed' && f.kind !== 'to_confirm').sort((a, b) => b.created - a.created)
          .map(f => ({title: f.label ?? f.text, value: f.value, at: relTime(f.created, now),
            replaced: subjects.filter(o => o.state === 'superseded' && f.replaces === o.id).map(o => o.value ?? o.text)})),
        saving: g.saving, ai: g.ai};
    },
    confirm() {
      return {items: unsure.map(u => ({...u.card, reason: u.reason, confidence: u.item.confidence, confidenceLabel: CONF(u.item.confidence)}))};
    },
    settings() {
      const month = today.slice(0, 7);
      const rows = d.usage;
      const sum = (xs, k) => xs.reduce((s, x) => s + (x[k] ?? 0), 0);
      const todayRows = rows.filter(u => dayOf(u.created) === today), monthRows = rows.filter(u => dayOf(u.created).startsWith(month));
      return {
        account: {name: d.me.name, auth: d.demo ? 'デモ表示（ログインなし）' : (d.auth ?? 'LINE ログイン'), role: 'オーナー'},
        ai: {global: d.aiGlobal, monthly: d.budget.monthly, daily: d.budget.daily},
        usage: {today: sum(todayRows, 'cost_usd'), month: sum(monthRows, 'cost_usd'),
          remainingMonth: Math.max(0, d.budget.monthly - sum(monthRows, 'cost_usd')), remainingToday: Math.max(0, d.budget.daily - sum(todayRows, 'cost_usd')),
          callsToday: todayRows.length, callsMonth: monthRows.length,
          tokens: {input: sum(monthRows, 'input_tokens'), cached: sum(monthRows, 'cached_tokens'), output: sum(monthRows, 'output_tokens')},
          byGroup: d.groups.map(g => { const xs = monthRows.filter(u => u.conversation_id === g.id);
            return {name: g.name, calls: xs.length, cost: sum(xs, 'cost_usd')}; })},
        groups: d.groups.map(g => ({id: g.id, name: g.name, saving: g.saving, ai: g.ai,
          lastAnalyzed: g.lastAnalyzed ? relTime(g.lastAnalyzed, now) : '未解析', pending: g.pending,
          error: g.error && {label: ERRORS[g.error.code] ?? 'エラー', at: relTime(g.error.at, now), retried: !!g.error.retried}})),
        retentionDays: d.retentionDays,
        about: ['ホームの案内文とアシさんの表情は、解析結果からテンプレートで作っています（追加の AI 呼び出しはありません）。',
          '表示は閲覧専用です。誤判定の訂正と設定の変更は次の版で追加します。']
      };
    }
  };

  // 根拠の発言: 送信取消済みは本文を出さず件数だけ、保存期間を過ぎた・消えた発言も件数だけ返す。
  function evidenceOf(type, id, conv) {
    const mids = d.evidence.filter(e => e.item_type === type && e.item_id === id).map(e => e.mid);
    const limit = now - d.retentionDays * DAY;
    const shown = [], hidden = {withdrawn: 0, expired: 0};
    for (const mid of mids) {
      const m = d.messages.find(x => x.mid === mid && x.conversation_id === conv);
      if (!m || m.sent < limit) hidden.expired++;
      else if (m.withdrawn || m.body == null) hidden.withdrawn++;
      else shown.push({who: person(conv, m.sender), mine: isMe(conv, m.sender), body: m.body, at: relTime(m.sent, now), sent: m.sent});
    }
    return {messages: shown.sort((a, b) => a.sent - b.sent).map(({sent, ...m}) => m), hidden};
  }

  function historyText(r, conv) {
    let diff = {};
    try { diff = JSON.parse(r.diff || '{}'); } catch {}
    if (r.op === 'create') return `タスクとして記録（担当 ${person(conv, diff.assignee)}）`;
    if (r.op === 'complete') return diff.event ? `${EVENT_LABEL[diff.event] ?? '完了'}で完了扱いに` : '完了';
    if (r.op === 'cancel') return '取消';
    const parts = [];
    if (diff.event) parts.push(EVENT_LABEL[diff.event] ?? diff.event);
    if (diff.due) parts.push(`期限を ${/^\d{4}-/.test(diff.due) ? md(diff.due) : `「${diff.due}」`} に変更`);
    if (diff.assignee) parts.push(`担当を ${person(conv, diff.assignee)} に変更`);
    if (diff.title) parts.push(`タスク名を「${diff.title}」に変更`);
    return parts.join('・') || '更新';
  }
}

const ERRORS = {provider_timeout: '前回の解析がタイムアウト（再試行済み）', budget: '予算の上限で解析を延期', stopped: '停止により解析を取り消し',
  commit: '結果の保存に失敗', provider_exception: 'AI サービスの一時的なエラー'};
