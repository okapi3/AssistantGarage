import test from 'node:test';
import assert from 'node:assert/strict';
import {legacyDb, migrate, snapshot} from './migration-helpers.mjs';

test('移行 0004: 既存の行を変えず、既存の事実は対象なしの確定版になる', () => {
  const sql = legacyDb();
  const before = snapshot(sql);
  migrate(sql, '0004');
  assert.deepEqual(snapshot(sql, {facts: ['subject_id', 'state', 'superseded_by']}), before);
  assert.deepEqual(sql.prepare('SELECT subject_id,state,superseded_by FROM facts').all().map(r => ({...r})),
    [{subject_id: null, state: 'confirmed', superseded_by: null}, {subject_id: null, state: 'confirmed', superseded_by: null}]);
  assert.equal(sql.prepare('SELECT count(*) n FROM fact_subjects').get().n, 0);
  assert.throws(() => sql.exec(`UPDATE facts SET state='bogus'`));
});

test('移行 0004: 再適用しても既存の行は変わらない（テーブルと索引は IF NOT EXISTS）', () => {
  const sql = legacyDb();
  migrate(sql, '0004');
  const before = snapshot(sql);
  assert.throws(() => migrate(sql, '0004'), /duplicate column/);
  assert.deepEqual(snapshot(sql), before);
});
