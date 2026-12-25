// 緊急停止（/asista ai off・全体停止）の架空シナリオ。書式は scenarios.mjs と同じ。
import assert from 'node:assert/strict';
import {A, B, analysis, ok} from '../helpers.mjs';

const fail = {status: 'error', retryable: true, usage: null, errorCode: 'server_error'};
const jobOf = (f, body) => f.all('SELECT job FROM memory WHERE body=?', body)[0].job;
const sentText = f => f.calls.map(c => JSON.stringify(c.input)).join('\n');

export const scenarios = [
  {id: 'stop-01', tag: '停止中', title: '/asista ai off で止まり、停止中の発言は何度起動しても送らず、再開後も遡らない',
    setup: f => { f.env.ADMIN_USER_IDS = A; },
    phases: [
      {msgs: [[200, B, '停止直前の発言'], [190, B, '/asista ai off'], [180, B, '停止中の発言 1']], runAgo: 170},
      {msgs: [[150, B, '停止中の発言 2']], runAgo: 100},
      {msgs: [[60, A, '/asista ai on'], [50, B, '再開後の発言']],
        respond: req => {
          assert.deepEqual(req.input.new_messages.map(m => m.text), ['再開後の発言']);
          assert.deepEqual(req.input.context_messages, []);
          return ok(analysis());
        }}],
    expect: {calls: 1},
    check: f => {
      for (const body of ['停止直前の発言', '停止中の発言 1', '停止中の発言 2']) assert.equal(jobOf(f, body), 0, body);
      assert.ok(!sentText(f).includes('停止'));
    }},
  {id: 'stop-02', tag: '停止中', title: '再試行待ちのジョブは /asista ai off で取り消し、すぐ再開しても実行しない',
    setup: f => { f.env.ADMIN_USER_IDS = A; },
    phases: [
      {msgs: [[200, B, '失敗した解析の発言']], runAgo: 190, respond: fail},
      {msgs: [[180, B, '/asista ai off'], [175, A, '/asista ai on']], runAgo: 100},
      {msgs: [[50, B, '再開後の発言']],
        respond: req => {
          assert.deepEqual(req.input.new_messages.map(m => m.text), ['再開後の発言']);
          assert.deepEqual(req.input.context_messages, []);
          return ok(analysis());
        }}],
    expect: {calls: 2},
    check: f => {
      assert.deepEqual(f.all('SELECT status,error_code FROM analysis_jobs ORDER BY id').map(r => [r.status, r.error_code]),
        [['failed', 'stopped'], ['done', null]]);
      assert.equal(jobOf(f, '失敗した解析の発言'), 0);
    }},
  {id: 'stop-03', tag: '停止中', title: '全体停止（ai_settings.enabled=0）中の再試行待ちジョブは定期実行で取り消し、再開後も実行しない',
    custom: async f => {
      await f.send([f.say(200, B, '失敗した解析の発言')]);
      await f.run(f.mock(fail), 190);
      f.sql.exec(`UPDATE ai_settings SET value='0' WHERE key='enabled'`);
      await f.run(f.mock(ok(analysis())), 100);
      f.sql.exec(`UPDATE ai_settings SET value='1' WHERE key='enabled'`);
      await f.send([f.say(50, B, '再開後の発言')]);
      await f.run(f.mock(req => {
        assert.deepEqual(req.input.new_messages.map(m => m.text), ['再開後の発言']);
        return ok(analysis());
      }), 0);
    },
    expect: {calls: 2},
    check: f => {
      assert.deepEqual(f.all('SELECT status,error_code FROM analysis_jobs ORDER BY id').map(r => [r.status, r.error_code]),
        [['failed', 'stopped'], ['done', null]]);
      assert.equal(jobOf(f, '失敗した解析の発言'), 0);
    }},
  {id: 'stop-04', tag: '停止中', title: '解析中に /asista ai off が届いたら、費用だけ精算して結果は保存しない',
    setup: f => { f.duringCall = () => f.send([f.say(5, B, '/asista ai off')]); },
    msgs: [[30, A, '見積書お願いします'], [29, B, 'やります']],
    ai: {tasks: [{title: '見積書', assignee: 'P2', requester: 'P1', evidence: ['m1', 'm2']}],
      balls: [{holder: 'P2', kind: 'work', about: '見積書'}], facts: [{text: '見積書を作る'}]},
    expect: {calls: 1, tasks: [], facts: [], balls: []},
    check: f => {
      assert.deepEqual(f.all('SELECT status,error_code FROM analysis_jobs').map(r => [r.status, r.error_code]), [['failed', 'stopped']]);
      assert.equal(f.all('SELECT count(*) n FROM summaries')[0].n, 0);
      assert.equal(f.all('SELECT count(*) n FROM ai_usage')[0].n, 1);
      for (const body of ['見積書お願いします', 'やります']) assert.equal(jobOf(f, body), 0);
      assert.equal(f.all(`SELECT lease_until FROM conversations`)[0].lease_until, null);
    }}
];
