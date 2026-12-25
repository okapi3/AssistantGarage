// 管理ダッシュボードのプレビュー用の架空データ。実在の人物・会社・会話とは関係ない。
// 形は D1 の行（tasks・requests・facts など）に合わせ、日時は表示する時点からの相対で作る。
const DAY = 86400000, JST = 9 * 3600000;

export function demoData(now) {
  const today = Math.floor((now + JST) / DAY) * DAY - JST;
  const at = (days, hm) => { const [h, m] = hm.split(':').map(Number); return today + days * DAY + (h * 60 + m) * 60000; };
  const date = days => new Date(today + days * DAY + JST).toISOString().slice(0, 10);
  const monthEnd = (() => { const d = new Date(now + JST); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); })();

  const groups = [
    {id: 1, name: '春の販促プロジェクト', saving: 'on', ai: 'on', lastAnalyzed: now - 12 * 60000, pending: 3, error: null},
    {id: 2, name: '店舗リニューアル定例', saving: 'on', ai: 'on', lastAnalyzed: now - 70 * 60000, pending: 0,
      error: {code: 'provider_timeout', at: now - 70 * 60000, retried: true}},
    {id: 3, name: '総務・経理の連絡', saving: 'stopped', ai: 'off', lastAnalyzed: at(-2, '18:40'), pending: 0, error: null}
  ];
  const people = {
    1: {P1: 'おかぴ', P2: '佐藤さん', P3: '田中さん'},
    2: {P1: 'おかぴ', P2: '山本さん', P3: '小林さん'},
    3: {P1: 'おかぴ', P2: '中村さん'}
  };
  const task = (id, conversation_id, title, o) => ({id, conversation_id, key: 'T' + id, title, assignee: 'P1', requester: null,
    due_date: null, due_text: null, due_certainty: 'unknown', status: 'open', stage: 'accepted', needs_confirmation: 0,
    confidence: 0.9, commitment: 1, strength: 'firm', trigger_text: null, ...o});
  const tasks = [
    task(1, 1, '販促資料の作成', {requester: 'P2', due_date: date(0), due_text: '明日の夕方まで', due_certainty: 'inferred',
      confidence: 0.93, created: at(-1, '15:06'), updated: at(-1, '15:06')}),
    task(2, 2, '見積書の再提出', {requester: 'P2', due_date: date(-1), due_text: '昨日まで', due_certainty: 'explicit',
      stage: 'in_progress', confidence: 0.95, created: at(-3, '11:20'), updated: at(-2, '09:30')}),
    task(3, 1, 'チラシ入稿データの作成', {assignee: 'P3', requester: 'P1', due_date: date(0), stage: 'awaiting_review', status: 'done',
      confidence: 0.91, created: at(-2, '16:00'), updated: at(0, '09:12')}),
    task(4, 2, '什器レイアウト案の共有', {assignee: 'P3', requester: 'P1', due_date: date(1), due_text: '明日まで',
      due_certainty: 'inferred', stage: 'in_progress', confidence: 0.88, created: at(-1, '10:15'), updated: at(-1, '17:40')}),
    task(5, 1, 'SNS 告知文の下書き', {requester: 'P2', due_date: date(3), due_text: '週末まで', due_certainty: 'inferred',
      confidence: 0.86, created: at(-1, '15:08'), updated: at(-1, '15:08')}),
    task(6, 3, '経費精算の提出', {requester: 'P2', due_date: monthEnd, due_text: '月末まで', due_certainty: 'explicit',
      confidence: 0.9, created: at(-4, '13:00'), updated: at(-4, '13:00')}),
    task(7, 2, '内装業者への日程連絡', {due_text: '来週あたり', needs_confirmation: 1, strength: 'tentative', confidence: 0.64,
      created: at(-1, '18:02'), updated: at(-1, '18:02')}),
    task(8, 1, 'ポスター印刷の発注', {requester: 'P2', due_date: date(1), stage: 'awaiting_review', status: 'done',
      confidence: 0.89, created: at(-3, '10:00'), updated: at(0, '08:15')}),
    task(9, 3, '請求書の送付', {requester: 'P2', due_date: date(-2), stage: 'completed', status: 'done', confidence: 0.94,
      created: at(-5, '09:00'), updated: at(-2, '14:00')}),
    task(10, 2, '看板デザインの修正', {requester: 'P3', due_date: date(2), due_text: '今週中', due_certainty: 'inferred',
      stage: 'in_progress', confidence: 0.82, created: at(-9, '14:00'), updated: at(-2, '11:05')}),
    task(11, 1, '撮影小物の手配', {assignee: 'P2', requester: 'P1', commitment: 0, needs_confirmation: 1, confidence: 0.58,
      created: at(0, '08:52'), updated: at(0, '08:52')})
  ];
  const request = (id, conversation_id, title, requester, addressee, created, o) => ({id, conversation_id, key: 'R' + id, title,
    requester, addressee, kind: 'question', status: 'awaiting_reply', confidence: 0.9, needs_confirmation: 0, created, updated: created, ...o});
  const requests = [
    request(1, 1, '撮影日の候補を伝える', 'P2', 'P1', at(0, '08:40')),
    request(2, 3, '出張申請の承認可否', 'P2', 'P1', at(-1, '16:20'), {kind: 'confirmation'}),
    request(3, 2, '見積の支払条件の確認', 'P1', 'P2', at(-2, '10:05')),
    request(4, 1, 'ロゴ使用の可否', 'P1', 'P3', at(0, '09:30')),
    request(5, 2, '照明の色味についての意見', 'P3', 'P1', at(-1, '19:10'), {needs_confirmation: 1, confidence: 0.61})
  ];
  const balls = [
    {id: 1, conversation_id: 2, holder: 'P1', kind: 'reply', about: 'オープン日の集合時刻を返事する', origin: 'ai', status: 'active',
      confidence: 0.84, created: at(0, '07:55')}
  ];
  const fact = (id, conversation_id, kind, text, value, state, created, o) => ({id, conversation_id, kind, text, value, state,
    confidence: 0.9, needs_confirmation: 0, created, ...o});
  const facts = [
    fact(1, 2, 'schedule', 'オープン日', '1 月 14 日（木）10:00', 'superseded', at(-4, '10:00'), {label: 'オープン日'}),
    fact(2, 2, 'schedule', 'オープン日', '1 月 15 日（金）10:00', 'confirmed', at(0, '07:50'), {label: 'オープン日', replaces: 1}),
    fact(3, 1, 'amount', 'チラシ印刷の予算', '12 万円', 'confirmed', at(-1, '15:10'), {label: 'チラシ印刷の予算'}),
    fact(4, 1, 'decision', '撮影はスタジオ A で行う', null, 'confirmed', at(-2, '17:30')),
    fact(5, 2, 'schedule', '内覧会', '1 月 12 日に前倒し？', 'proposed', at(-1, '18:00'), {label: '内覧会', confidence: 0.7}),
    fact(6, 3, 'to_confirm', '交通費の上限が変わったか不明', null, 'confirmed', at(-2, '18:30'), {needs_confirmation: 1, confidence: 0.55})
  ];
  const summaries = [
    {conversation_id: 1, topic: '春の販促：資料と撮影の準備', created: now - 12 * 60000,
      situation: '佐藤さんから販促資料と SNS 告知文の依頼があり、おかぴさんが引き受けた。チラシの入稿データは田中さんが作成し、確認待ち。撮影日の候補を佐藤さんが待っている。',
      decided: ['撮影はスタジオ A で行う', 'チラシ印刷の予算は 12 万円'], unresolved: ['撮影日', 'ロゴ使用の可否']},
    {conversation_id: 2, topic: '店舗リニューアル：見積とオープン日', created: now - 70 * 60000,
      situation: 'オープン日が 1 月 15 日（金）に変更された。見積書の再提出が期限を過ぎている。小林さんが什器レイアウト案を作成中。',
      decided: ['オープン日は 1 月 15 日（金）10:00'], unresolved: ['内覧会の日程', '支払条件']},
    {conversation_id: 3, topic: '経費精算と出張申請', created: at(-2, '18:40'),
      situation: '月末までの経費精算の提出と、出張申請の承認可否の返事が残っている。現在このグループは保存を停止中。',
      decided: ['請求書は送付済み'], unresolved: ['交通費の上限']}
  ];
  const msg = (mid, conversation_id, sender, body, sent, o) => ({mid, conversation_id, sender, body, sent, withdrawn: 0, ...o});
  const messages = [
    msg('m101', 1, 'P2', '明日の夕方までに、販促資料をまとめてもらえますか？', at(-1, '15:02')),
    msg('m102', 1, 'P1', '承知しました。明日中にお送りします。', at(-1, '15:05')),
    msg('m103', 1, 'P2', 'あと SNS の告知文も、週末までに下書きをお願いします。', at(-1, '15:07')),
    msg('m104', 1, 'P1', 'はい、あわせて進めます。', at(-1, '15:08')),
    msg('m105', 1, 'P3', 'チラシの入稿データができました。ご確認お願いします。', at(0, '09:12')),
    msg('m106', 1, 'P2', '撮影日の候補、いくつか教えてもらえますか？', at(0, '08:40')),
    msg('m107', 1, 'P1', 'ポスターの発注内容を送りました。ご確認ください。', at(0, '08:15')),
    msg('m108', 1, 'P1', '撮影の小物、佐藤さんにお願いできたりしますか？', at(0, '08:52')),
    msg('m201', 2, 'P2', '見積の金額を修正して、再提出をお願いします。', at(-3, '11:15')),
    msg('m202', 2, 'P1', '了解です。修正して提出します。', at(-3, '11:20')),
    msg('m203', 2, 'P2', 'すみません、提出は昨日までにお願いできますか。', at(-2, '09:28')),
    msg('m204', 2, 'P1', '今日の夜に連絡します（取消済み）', at(-2, '11:00'), {withdrawn: 1, body: null}),
    msg('m205', 2, 'P1', 'できたら来週あたりに内装業者へ日程を連絡しておきます。', at(-1, '18:02')),
    msg('m210', 2, 'P3', '看板の文字、もう少し大きくしたいです。', at(-9, '14:00')),
    msg('m211', 2, 'P3', '看板の修正、今週中にお願いできますか。', at(-2, '11:00')),
    msg('m212', 2, 'P1', '承知しました。', at(-2, '11:05')),
    msg('m213', 2, 'P3', '照明の色味、少し暖かめがいいかなと思っています。どうでしょう？', at(-1, '19:10')),
    msg('m301', 3, 'P2', '経費精算、月末までに提出をお願いします。', at(-4, '13:00')),
    msg('m302', 3, 'P2', '出張申請、承認してよいか教えてください。', at(-1, '16:20'))
  ];
  const ev = (item_type, item_id, ...mids) => mids.map(mid => ({item_type, item_id, mid}));
  const evidence = [
    ...ev('task', 1, 'm101', 'm102'), ...ev('task', 2, 'm201', 'm202', 'm203', 'm204'), ...ev('task', 3, 'm105'),
    ...ev('task', 5, 'm103', 'm104'), ...ev('task', 6, 'm301'), ...ev('task', 7, 'm205'), ...ev('task', 8, 'm107'),
    ...ev('task', 10, 'm210', 'm211', 'm212'), ...ev('task', 11, 'm108'),
    ...ev('request', 1, 'm106'), ...ev('request', 2, 'm302'), ...ev('request', 5, 'm213')
  ];
  const rev = (task_id, op, diff, created) => ({task_id, op, diff: JSON.stringify(diff), created});
  const taskRevisions = [
    rev(1, 'create', {title: '販促資料の作成', assignee: 'P1', requester: 'P2', due: date(0)}, at(-1, '15:06')),
    rev(2, 'create', {title: '見積書の再提出', assignee: 'P1', requester: 'P2'}, at(-3, '11:20')),
    rev(2, 'update', {event: 'start'}, at(-3, '11:20')),
    rev(2, 'update', {due: date(-1)}, at(-2, '09:30')),
    rev(3, 'create', {title: 'チラシ入稿データの作成', assignee: 'P3', requester: 'P1'}, at(-2, '16:00')),
    rev(3, 'update', {event: 'request_review'}, at(0, '09:12')),
    rev(3, 'complete', {event: 'request_review'}, at(0, '09:12')),
    rev(8, 'create', {title: 'ポスター印刷の発注', assignee: 'P1', requester: 'P2'}, at(-3, '10:00')),
    rev(8, 'update', {event: 'request_review'}, at(0, '08:15')),
    rev(10, 'create', {title: '看板デザインの修正', assignee: 'P1', requester: 'P3'}, at(-9, '14:00')),
    rev(10, 'update', {event: 'reopen'}, at(-2, '11:05'))
  ];
  // 今月の AI 利用（1 日あたり数回〜20 回程度の解析）
  const usage = [];
  const dayOfMonth = new Date(now + JST).getUTCDate();
  for (let k = dayOfMonth - 1; k >= 0; k--)
    for (const [conversation_id, n] of [[1, 9], [2, 6], [3, k < 2 ? 0 : 3]]) {
      const d = today - k * DAY;
      for (let i = 0; i < n; i++) usage.push({conversation_id, created: d + (8 + i) * 3600000, input_tokens: 2400 + i * 37,
        cached_tokens: i % 3 ? 1800 : 0, output_tokens: 520 + i * 11, cost_usd: 0.00034 + (i % 4) * 0.00004, status: 'ok'});
    }
  return {demo: true, me: {name: 'おかぴ', alias: 'P1'}, groups, people, tasks, requests, balls, facts, summaries, messages, evidence,
    taskRevisions, usage, budget: {monthly: 3, daily: 0.2}, aiGlobal: true, retentionDays: 7};
}

// デザイン確認用の場面（朝・深夜・すべて完了）。表示時刻と架空データを場面に合わせて作る。
export const SCENES = ['day', 'morning', 'night', 'done'];
export function demoScene(now, scene) {
  const today = Math.floor((now + JST) / DAY) * DAY - JST;
  if (scene === 'day') {
    const t = today + 10 * 3600000;
    return {now: t, data: demoData(t)};
  }
  if (scene === 'morning') {
    const t = today + 8.5 * 3600000, d = demoData(t);
    d.tasks.find(x => x.id === 2).due_date = new Date(today + DAY + JST).toISOString().slice(0, 10);
    return {now: t, data: d};
  }
  if (scene === 'night') {
    const t = today + 40 * 60000;
    return {now: t, data: demoData(t - 41 * 60000)};
  }
  if (scene === 'done') {
    const t = today + 17.5 * 3600000, d = demoData(t);
    for (const x of d.tasks) if ([1, 2, 3].includes(x.id)) Object.assign(x, {status: 'done', stage: 'completed', updated: t - 90 * 60000});
    for (const r of d.requests) if (r.addressee === 'P1') r.status = 'answered';
    for (const b of d.balls) b.status = 'resolved';
    return {now: t, data: d};
  }
  return {now, data: demoData(now)};
}
