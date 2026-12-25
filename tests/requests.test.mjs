import test from 'node:test';
import assert from 'node:assert/strict';
import {purge} from '../src/core/retention.js';
import {SCHEMA} from '../src/core/prompt.js';
import {progressFor, requestFor} from '../src/core/views.js';
import {aiFixture, fixClock} from './helpers.mjs';
fixClock();
const DAY = 86400000;

test('保持期間: 依頼は未対応・引き受け済みを 90 日、閉じたものを 30 日で消し、根拠も掃除する', async () => {
  const f = aiFixture();
  const now = f.now, old = now - 31 * DAY, older = now - 91 * DAY;
  for (const [id, status, updated] of [[1, 'awaiting_reply', old], [2, 'awaiting_reply', older], [3, 'answered', old], [4, 'declined', now - DAY]]) {
    f.sql.prepare(`INSERT INTO requests(id,conversation_id,job_id,key,title,status,confidence,created,updated) VALUES(?,1,1,?,'架空',?,0.9,?,?)`)
      .run(id, 'R' + id, status, updated, updated);
    f.sql.prepare(`INSERT INTO evidence(item_type,item_id,conversation_id,mid,sent) VALUES('request',?,1,'x',0)`).run(id);
  }
  await purge(f.env.DB, now, true);
  assert.deepEqual(f.all('SELECT id FROM requests ORDER BY id').map(r => r.id), [1, 4]);
  assert.deepEqual(f.all(`SELECT item_id FROM evidence WHERE item_type='request' ORDER BY item_id`).map(r => r.item_id), [1, 4]);
});

test('スキーマ: request_ops と task_ops の event・request は Structured Outputs の必須項目を満たす', () => {
  const items = SCHEMA.properties.request_ops.items;
  assert.deepEqual(items.required, Object.keys(items.properties));
  const task = SCHEMA.properties.task_ops.items;
  for (const k of ['event', 'request']) assert.ok(task.required.includes(k), k);
});

test('表示: 依頼と段階を利用者の立場で読む', () => {
  const r = {requester: 'P1', addressee: 'P2', status: 'awaiting_reply'};
  assert.deepEqual(['P1', 'P2', 'P3'].map(me => requestFor(me, r)), ['awaiting_their_reply', 'awaiting_my_reply', 'others']);
  assert.equal(requestFor('P1', {...r, status: 'answered'}), 'closed');
  const t = {assignee: 'P2', requester: 'P1', status: 'open'};
  assert.deepEqual(['accepted', 'work_done', 'awaiting_review'].map(stage => progressFor('P1', {...t, stage})),
    ['awaiting_report', 'work_done', 'awaiting_my_review']);
  assert.equal(progressFor('P2', {...t, stage: null}), 'doing');
  assert.equal(progressFor('P2', {...t, stage: null, status: 'done'}), 'completed');
  assert.equal(progressFor('P1', {assignee: 'P1', requester: 'P1', status: 'open', stage: 'in_progress'}), 'doing');
});
