import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {legacyDb, migrate, snapshot} from './migration-helpers.mjs';

// 0006 より前の移行（ほかの機能のもの）を先に当てる。ほかの機能を切り戻しても単独で検証できるようにする。
const before0006 = readdirSync('migrations').map(f => f.slice(0, 4)).filter(n => n > '0003' && n < '0006').sort();

test('移行 0006: 既存の行を変えず、既存のタスクは強さ・条件なしで残る', () => {
  const sql = legacyDb();
  migrate(sql, ...before0006);
  const before = snapshot(sql);
  migrate(sql, '0006');
  assert.deepEqual(snapshot(sql, {tasks: ['strength', 'trigger_text']}), before);
  assert.deepEqual(sql.prepare('SELECT strength,trigger_text FROM tasks').all().map(r => ({...r})),
    [{strength: null, trigger_text: null}, {strength: null, trigger_text: null}]);
  assert.throws(() => sql.exec(`UPDATE tasks SET strength='social'`));
});
