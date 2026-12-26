import test from 'node:test';
import assert from 'node:assert/strict';
import {demoData, demoScene} from '../src/admin/demo.js';
import {createModel, dueOf, greeting} from '../src/admin/model.js';
import {handleApi} from '../src/admin/api.js';
import preview, {demoNow, pickScene} from '../src/admin/preview.js';
import worker from '../src/worker.js';
import {fixClock, NOW} from './helpers.mjs';
fixClock();

const HOUR = 3600000;
const model = (now = NOW) => createModel(demoData(now), now);
const get = (path, opts = {}) => handleApi(new Request(`https://local.test/admin/api/${path}`, opts),
  {load: () => demoData(NOW), now: NOW, demo: true});

test('架空データ: LINE 形式の ID を含まず、根拠の発言は同じ会話のものだけ', () => {
  const d = demoData(NOW);
  assert.doesNotMatch(JSON.stringify(d), /\b[UCR][0-9a-f]{32}\b/);
  for (const e of d.evidence) assert.ok(d.messages.some(m => m.mid === e.mid), e.mid);
  assert.equal(d.demo, true);
});

test('ホーム: 優先度順のセクションと、テンプレートの案内（期限切れを先に勧める）', () => {
  const h = model().home();
  assert.deepEqual(h.sections.map(s => s.id), ['overdue', 'today', 'my-reply', 'my-work', 'their-reply', 'review', 'unsure', 'decisions']);
  const titles = id => h.sections.find(s => s.id === id).items.map(i => i.title);
  assert.deepEqual(titles('overdue'), ['見積書の再提出']);
  assert.deepEqual(titles('today'), ['販促資料の作成']);
  assert.deepEqual(titles('my-reply'), ['出張申請の承認可否', '撮影日の候補を伝える', 'オープン日の集合時刻を返事する']);
  assert.deepEqual(titles('their-reply'), ['見積の支払条件の確認', 'ロゴ使用の可否']);
  assert.deepEqual(titles('review'), ['チラシ入稿データの作成', 'ポスター印刷の発注']);
  assert.ok(titles('unsure').includes('内装業者への日程連絡'));
  assert.equal(h.greeting, 'こんにちは、おかぴさん。');
  assert.equal(h.mood, 'concern');
  assert.equal(h.focusTotal, 6);
  assert.equal(h.message[0], 'アシさんのおすすめが 6 件あります。');
  assert.match(h.message[1], /期限を過ぎている「見積書の再提出」から一緒に片付けましょう/);
  assert.ok(!('note' in h), '開発者向けの説明は設定へ移した');
  assert.deepEqual(h.sections.filter(s => s.collapsed).map(s => s.id), ['their-reply', 'review', 'unsure', 'decisions']);
});

test('ホーム: 今日やることは優先度順の上位 3 件（期限切れ → 今日まで → 自分の返事）', () => {
  const h = model().home();
  assert.deepEqual(h.focus.map(c => [c.why, c.title]), [['期限切れ', '見積書の再提出'], ['今日まで', '販促資料の作成'], ['返事をする', '出張申請の承認可否']]);
  assert.equal(h.focusTotal, 6);
  for (const c of h.sections.flatMap(s => s.items)) assert.ok('groupId' in c && 'partner' in c, c.title);
  assert.equal(h.focus[0].partner, '山本さん');
});

test('ホーム: 期限切れが無ければ、昨日引き受けたタスクから始めるよう案内する', () => {
  const d = demoData(NOW);
  d.tasks = d.tasks.filter(t => t.id !== 2);
  const h = createModel(d, NOW).home();
  assert.equal(h.message[1], 'まずは昨日の「春の販促プロジェクト」で引き受けた販促資料の作成から始めるのがおすすめです。');
  assert.equal(h.mood, 'normal');
});

test('アシさん: 朝は笑顔、深夜は眠そうに急がせず、すべて片付けば完了の顔', () => {
  const morning = demoScene(NOW, 'morning'), night = demoScene(NOW, 'night'), done = demoScene(NOW, 'done');
  const m = createModel(morning.data, morning.now).home();
  assert.equal(m.mood, 'smile');
  assert.equal(m.greeting, 'おはようございます、おかぴさん。');
  const n = createModel(night.data, night.now).home();
  assert.equal(n.mood, 'sleepy');
  assert.equal(n.greeting, 'おかぴさん、遅くまでお疲れさまです。');
  assert.equal(n.message[0], '昨日からの持ち越しが 2 件ありますが、急ぎでなければ朝に取り掛かりましょう。');
  assert.equal(n.late, true);
  const late = Date.UTC(2026, 11, 22, 14, 30);
  assert.match(createModel(demoData(late), late).home().message[0], /明日の朝に取り掛かりましょう/);
  const f = createModel(done.data, done.now).home();
  assert.equal(f.mood, 'done');
  assert.deepEqual(f.focus, []);
  assert.match(f.message[0], /今日の分は全部おしまいです/);
});

test('アシさん: 抱えすぎのときは気遣い、返事が止まっていれば心配するが責めない', () => {
  const d = demoData(NOW);
  for (let i = 0; i < 4; i++) d.tasks.push({...d.tasks[0], id: 100 + i, title: `架空の作業 ${i}`});
  const busy = createModel(d, NOW).home();
  assert.match(busy.message[0], /少し多めです。全部を一度に抱えなくて大丈夫/);
  const calm = demoData(NOW);
  calm.tasks = calm.tasks.filter(t => ![1, 2].includes(t.id));
  calm.requests.find(r => r.id === 2).created = NOW - 30 * HOUR;
  const c = createModel(calm, NOW).home();
  assert.equal(c.mood, 'concern');
  assert.match(c.message[1], /中村さんへの返事（出張申請の承認可否）が昨日から止まっています/);
  for (const h of [busy, c]) assert.doesNotMatch(h.message.join(''), /にゃ|忘れて|遅れて|ダメ|なぜ/);
});

test('プレビューの場面: 深夜に開くと深夜の場面、?scene で切り替え、不明な値は無視', () => {
  assert.equal(createModel(pickScene(Date.UTC(2026, 11, 21, 16, 0), null).data, pickScene(Date.UTC(2026, 11, 21, 16, 0), null).now).home().mood, 'sleepy');
  const day = pickScene(Date.UTC(2026, 11, 21, 16, 0), 'day');
  assert.equal(createModel(day.data, day.now).home().greeting, 'おはようございます、おかぴさん。');
  assert.equal(pickScene(NOW, '__proto__').now, NOW);
});

test('設定: 開発者向けの説明（追加の AI 呼び出しなし）は設定の「このアプリについて」に出す', () => {
  assert.match(model().settings().about.join(''), /追加の AI 呼び出しはありません/);
});

test('あいさつは JST の時刻で変わり、期限は JST の日付で判定する', () => {
  const at = h => Date.UTC(2026, 11, 22, h - 9 < 0 ? h + 15 : h - 9) - (h - 9 < 0 ? 86400000 : 0);
  assert.equal(greeting(at(7)), 'おはようございます');
  assert.equal(greeting(at(13)), 'こんにちは');
  assert.equal(greeting(at(20)), 'こんばんは');
  assert.equal(greeting(at(2)), '遅くまでお疲れさまです');
  assert.equal(greeting(at(23)), '遅くまでお疲れさまです');
  const midnight = Date.UTC(2026, 11, 22, 15, 5);
  assert.equal(dueOf({due_date: '2026-12-22'}, midnight).level, 'overdue');
  assert.equal(dueOf({due_date: '2026-12-23'}, midnight).level, 'today');
});

test('確認待ち（status=done）もタスクの「確認待ち」と「相手」に出て、完了には出ない', () => {
  const m = model();
  assert.deepEqual(m.tasks('review').items.map(i => i.id), [3, 8]);
  assert.ok(m.tasks('theirs').items.some(i => i.id === 3));
  assert.ok(!m.tasks('done').items.some(i => i.id === 3 || i.id === 8));
  assert.equal(m.tasks('review').items[0].progress, '自分の確認待ち');
});

test('タスク詳細: 送信取消・保存期間切れの発言は本文を出さず件数だけ。履歴に差し戻しを表示', () => {
  const m = model();
  const t2 = m.task(2);
  assert.equal(t2.evidence.messages.length, 3);
  assert.deepEqual(t2.evidence.hidden, {withdrawn: 1, expired: 0});
  assert.ok(!JSON.stringify(t2).includes('取消済み'));
  const t10 = m.task(10);
  assert.deepEqual(t10.evidence.hidden, {withdrawn: 0, expired: 1});
  assert.ok(!JSON.stringify(t10).includes('もう少し大きく'));
  assert.ok(t10.history.some(x => x.text === '差し戻し'));
  assert.equal(m.task(9999), null);
  for (const k of ['assignee', 'requester', 'dueDetail', 'progress', 'group', 'summary', 'evidence', 'history', 'confidence'])
    assert.ok(k in t2, k);
});

test('API: GET だけを受け、不明なパス・不正な ID は 404、応答は no-store で noindex', async () => {
  const r = await get('home');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal((await r.json()).demo, true);
  assert.equal((await get('home', {method: 'POST'})).status, 405);
  for (const p of ['nope', 'tasks/abc', 'tasks/0', 'tasks/1/x', 'conversations/99', '__proto__'])
    assert.equal((await get(p)).status, 404, p);
  assert.equal((await get('tasks/2')).status, 200);
  const failing = await handleApi(new Request('https://local.test/admin/api/home'), {load: () => { throw new Error('x'); }, now: NOW});
  assert.equal(failing.status, 503);
});

test('プレビュー Worker: D1 が束縛されていたら起動を拒否し、Webhook を扱わない', async () => {
  const assets = {fetch: async () => new Response('asset')};
  assert.equal((await preview.fetch(new Request('https://p.test/admin/api/home'), {DB: {}, ASSETS: assets})).status, 500);
  const home = await preview.fetch(new Request('https://p.test/admin/api/home'), {ASSETS: assets});
  assert.equal(home.status, 200);
  assert.equal((await home.json()).demo, true);
  assert.equal((await preview.fetch(new Request('https://p.test/'), {ASSETS: assets})).status, 302);
  assert.equal((await preview.fetch(new Request('https://p.test/line/webhook', {method: 'POST'}), {ASSETS: assets})).status, 404);
  assert.equal(await (await preview.fetch(new Request('https://p.test/admin/'), {ASSETS: assets})).text(), 'asset');
});

test('プレビューの表示時刻: 朝 9:45（JST）より前は 9:45 に寄せ、デモの出来事が未来にならない', () => {
  const morning = Date.UTC(2026, 11, 22, 0, 45);
  assert.equal(demoNow(Date.UTC(2026, 11, 21, 15, 48)), morning);
  assert.equal(demoNow(Date.UTC(2026, 11, 22, 0, 10)), morning);
  assert.equal(demoNow(NOW), NOW);
  const h = createModel(demoData(morning), morning).home();
  assert.equal(h.greeting, 'おはようございます、おかぴさん。');
  assert.ok(!JSON.stringify(h).includes('たった今'));
});

test('未ログインの管理 API は実データを返さず 401', async () => {
  const {fixture} = await import('../local.mjs');
  const {env} = fixture();
  for (const p of ['/admin/api/home', '/admin/api/tasks/1', '/admin/api/conversations']) {
    const r = await worker.fetch(new Request('https://local.test' + p), env);
    assert.equal(r.status, 401, p);
    assert.equal((await r.json()).error, 'unauthorized');
  }
  assert.equal((await worker.fetch(new Request('https://local.test/'), env)).status, 404);
  assert.equal((await worker.fetch(new Request('https://local.test/line/webhook'), env)).status, 404);
});

test('プレビュー Worker: セッション API はデモ扱いで、ログインを始めない', async () => {
  const {default: preview} = await import('../src/admin/preview.js');
  const res = await preview.fetch(new Request('https://local.test/admin/api/session'), {ASSETS: {fetch: async () => new Response('asset')}});
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {authenticated: true, login: false, demo: true});
});

test('夜中（JST 0 時直後）でも今日・昨日の区切りがずれない', () => {
  const now = Date.UTC(2026, 11, 22, 15, 5) + HOUR * 0;
  const h = createModel(demoData(now), now).home();
  assert.equal(h.greeting, 'おかぴさん、遅くまでお疲れさまです。');
  assert.equal(h.mood, 'sleepy');
  assert.deepEqual(h.sections.find(s => s.id === 'today').items.map(i => i.title), ['販促資料の作成']);
});
