import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {legacyDb, migrate, snapshot} from './migration-helpers.mjs';

// 0005 より前の移行（ほかの機能のもの）を先に当てる。ほかの機能を切り戻しても単独で検証できるようにする。
const before0005 = readdirSync('migrations').map(f => f.slice(0, 4)).filter(n => n > '0003' && n < '0005').sort();
const prepared = () => { const sql = legacyDb(); migrate(sql, ...before0005); return sql; };

test('移行 0005: 既存の行を変えず、evidence は作り直しても行がそのまま残る', () => {
  const sql = prepared();
  const before = snapshot(sql);
  migrate(sql, '0005');
  assert.deepEqual(snapshot(sql, {tasks: ['stage', 'request_id'], balls: ['origin']}), before);
  assert.deepEqual(sql.prepare('SELECT stage,request_id FROM tasks').all().map(r => ({...r})),
    [{stage: null, request_id: null}, {stage: null, request_id: null}]);
  assert.deepEqual(sql.prepare('SELECT origin FROM balls').all().map(r => r.origin), ['ai']);
  assert.equal(sql.prepare('SELECT count(*) n FROM requests').get().n, 0);
  assert.deepEqual(sql.prepare(`SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='evidence' AND name NOT LIKE 'sqlite_%'`)
    .all().map(r => r.name), ['evidence_message']);
});

test('移行 0005: 新しい種別と制約', () => {
  const sql = prepared();
  migrate(sql, '0005');
  sql.exec(`INSERT INTO evidence(item_type,item_id,conversation_id,mid,sent) VALUES('request',1,1,'1',2)`);
  assert.throws(() => sql.exec(`INSERT INTO evidence(item_type,item_id,conversation_id,mid,sent) VALUES('bogus',1,1,'1',2)`));
  assert.throws(() => sql.exec(`INSERT INTO evidence(item_type,item_id,conversation_id,mid,sent) VALUES('task',1,1,'1',9)`), /UNIQUE|PRIMARY/);
  assert.throws(() => sql.exec(`UPDATE tasks SET stage='bogus'`));
  assert.throws(() => sql.exec(`UPDATE balls SET origin='bogus'`));
  assert.throws(() => sql.exec(`INSERT INTO requests(conversation_id,job_id,key,title,status,confidence,created,updated)
    VALUES(1,5,'R1','架空','bogus',0.9,3,3)`));
});
