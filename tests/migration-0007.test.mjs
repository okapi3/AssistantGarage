import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {legacyDb, migrate, snapshot} from './migration-helpers.mjs';

const before0007 = readdirSync('migrations').map(f => f.slice(0, 4)).filter(n => n > '0003' && n < '0007').sort();

test('移行 0007: 既存の行を変えず、会話をワークスペース 1 にだけ結ぶ', () => {
  const sql = legacyDb();
  migrate(sql, ...before0007);
  const before = snapshot(sql);
  migrate(sql, '0007');
  assert.deepEqual(snapshot(sql), before);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM workspaces').get().n, 1);
  assert.deepEqual(sql.prepare('SELECT conversation_id FROM workspace_conversations').all().map(r => r.conversation_id), [1]);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM users').get().n, 0);
});
