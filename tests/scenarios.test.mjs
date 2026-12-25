import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {aiFixture, analysis, fixClock, ok, GROUP, NOW, USERS} from './helpers.mjs';

// tests/fixtures/scenarios*.mjs をすべて読む。機能ごとのシナリオは別ファイルに置き、個別に追加・削除できるようにする。
const files = readdirSync(new URL('./fixtures/', import.meta.url)).filter(f => /^scenarios.*\.mjs$/.test(f)).sort();
const scenarios = (await Promise.all(files.map(f => import(`./fixtures/${f}`)))).flatMap(m => m.scenarios);

test('シナリオは 50 件以上・必要な分類を網羅', () => {
  assert.ok(scenarios.length >= 50, `${scenarios.length} 件`);
  assert.equal(new Set(scenarios.map(s => s.id)).size, scenarios.length);
  for (const tag of ['業務', '雑談', '冗談', '曖昧', '期限変更', '予定変更', '完了', '取消', '複数人', '複数話題', '返信待ち',
    '既読スルー', '日付跨ぎ', '相対日付', '個人情報', 'インジェクション', '送信取消', '停止中', '重複', 'API障害', '予算超過'])
    assert.ok(scenarios.some(s => s.tag === tag), tag);
});

for (const sc of scenarios) test(`${sc.id} [${sc.tag}] ${sc.title}`, async () => {
  fixClock(sc.at ?? NOW);
  const f = aiFixture(sc.fixture);
  await sc.setup?.(f);
  if (sc.msgs) assert.equal(await f.send(sc.msgs.map(m => f.say(...m))), 200);
  const provider = responder => ({name: 'openai', analyze: async req => {
    f.calls.push(req);
    if (f.duringCall) { const hook = f.duringCall; f.duringCall = null; await hook(); }
    return typeof responder === 'function' ? responder(req, f.calls.length, f) : responder;
  }});
  if (sc.custom) await sc.custom(f);
  else for (const ph of sc.phases ?? [{ai: sc.ai, respond: sc.respond, runAgo: sc.runAgo}]) {
    if (ph.msgs) assert.equal(await f.send(ph.msgs.map(m => f.say(...m))), 200);
    if (ph.events) assert.equal(await f.send(ph.events(f)), 200);
    await f.run(provider(ph.respond ?? ok(analysis(ph.ai))), ph.runAgo ?? 0);
  }

  // 外部 AI への送信内容に、グループ ID・ユーザー ID・メッセージ ID が一切含まれない。
  for (const c of f.calls) {
    const sent = c.system + JSON.stringify(c.input);
    for (const id of [GROUP, ...USERS, ...f.ids]) assert.ok(!sent.includes(id), `送信内容に ID: ${id}`);
  }
  const e = sc.expect ?? {};
  assert.equal(f.calls.length, e.calls ?? (sc.phases?.length ?? 1), 'API 呼び出し回数');
  if (e.tasks) {
    const rows = f.all('SELECT * FROM tasks ORDER BY id');
    assert.equal(rows.length, e.tasks.length, 'タスク件数');
    e.tasks.forEach((t, i) => { for (const [k, v] of Object.entries(t)) assert.equal(rows[i][k], v, `tasks[${i}].${k}`); });
  }
  if (e.facts) assert.deepEqual(f.all(`SELECT kind FROM facts WHERE status='active' ORDER BY id`).map(r => r.kind), e.facts);
  if (e.balls) assert.deepEqual(f.all(`SELECT holder,kind FROM balls WHERE status='active' ORDER BY id`).map(r => [r.holder, r.kind]), e.balls);
  await sc.check?.(f);
});
