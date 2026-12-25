import test from 'node:test';
import assert from 'node:assert/strict';
import {demoData} from '../src/admin/demo.js';
import {createModel, dueOf, greeting} from '../src/admin/model.js';
import {handleApi} from '../src/admin/api.js';
import preview, {demoNow} from '../src/admin/preview.js';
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
  assert.equal(h.briefing[0], '今日中に対応したいことが 5 件あります。');
  assert.match(h.briefing[1], /期限を過ぎている「見積書の再提出」/);
  assert.equal(h.briefing[2], '確認をお願いされている件も 1 件あります。');
});

test('ホーム: 期限切れが無ければ、昨日引き受けたタスクから始めるよう案内する', () => {
  const d = demoData(NOW);
  d.tasks = d.tasks.filter(t => t.id !== 2);
  const h = createModel(d, NOW).home();
  assert.equal(h.briefing[1], 'まずは昨日の「春の販促プロジェクト」で引き受けた販促資料の作成から始めるのがおすすめです。');
});

test('あいさつは JST の時刻で変わり、期限は JST の日付で判定する', () => {
  const at = h => Date.UTC(2026, 11, 22, h - 9 < 0 ? h + 15 : h - 9) - (h - 9 < 0 ? 86400000 : 0);
  assert.equal(greeting(at(7)), 'おはようございます');
  assert.equal(greeting(at(13)), 'こんにちは');
  assert.equal(greeting(at(20)), 'こんばんは');
  assert.equal(greeting(at(2)), '遅くまでおつかれさまです');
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

test('本番 Worker は認証が完成するまで /admin を公開しない', async () => {
  for (const p of ['/admin/', '/admin/api/home', '/admin/api/tasks/1'])
    assert.equal((await worker.fetch(new Request('https://local.test' + p), {})).status, 404, p);
});

test('夜中（JST 0 時直後）でも今日・昨日の区切りがずれない', () => {
  const now = Date.UTC(2026, 11, 22, 15, 5) + HOUR * 0;
  const h = createModel(demoData(now), now).home();
  assert.equal(h.greeting, '遅くまでおつかれさまです、おかぴさん。');
  assert.deepEqual(h.sections.find(s => s.id === 'today').items.map(i => i.title), ['販促資料の作成']);
});
