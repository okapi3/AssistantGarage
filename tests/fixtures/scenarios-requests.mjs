// 依頼とタスクの分離・タスクの段階・導出ボール（v0.3.0）の架空シナリオ。書式は scenarios.mjs と同じ。
import assert from 'node:assert/strict';
import {A, B, analysis, ok} from '../helpers.mjs';
import {isUnresolved, progressFor, requestFor, UNRESOLVED_TASK} from '../../src/core/views.js';

const rows = (f, sql) => f.all(sql).map(r => ({...r}));
const requests = f => rows(f, 'SELECT key,status,task_id,needs_confirmation FROM requests ORDER BY id');
const balls = f => f.all(`SELECT holder,kind,origin FROM balls WHERE status='active' ORDER BY id`).map(r => [r.holder, r.kind, r.origin]);
const ask = {title: '見積書の送付', requester: 'P1', addressee: 'P2'};

export const scenarios = [
  {id: 'req-01', tag: '依頼', title: '未了承の依頼は返答待ち → 了承でタスクになり、返答のボールが消える',
    phases: [
      {msgs: [[310, A, 'お疲れ様です'], [305, B, 'お疲れ様です'], [300, A, '見積書を送っていただけますか？']], runAgo: 290, ai: {requests: [ask]}},
      {msgs: [[200, B, '承知しました']],
        respond: req => {
          assert.deepEqual(req.input.open_requests, [{key: 'R1', kind: 'task', title: '見積書の送付', requester: 'P1', addressee: 'P2', status: 'awaiting_reply'}]);
          return ok(analysis({requests: [{op: 'accept', target: 'R1'}]}));
        }}],
    check: f => {
      assert.deepEqual(requests(f), [{key: 'R1', status: 'accepted', task_id: 1, needs_confirmation: 0}]);
      assert.deepEqual(rows(f, 'SELECT key,title,assignee,requester,stage,request_id,commitment FROM tasks'),
        [{key: 'T1', title: '見積書の送付', assignee: 'P2', requester: 'P1', stage: 'accepted', request_id: 1, commitment: 1}]);
      assert.deepEqual(balls(f), []);
      assert.equal(f.all(`SELECT count(*) n FROM evidence WHERE item_type='task'`)[0].n, 1);
    }},
  {id: 'req-02', tag: '依頼', title: '返答待ちの間は、依頼された人に返答のボールを導く',
    msgs: [[40, A, 'お疲れ様です'], [35, B, 'お疲れ様です'], [30, A, '見積書を送っていただけますか？']],
    ai: {requests: [ask]},
    expect: {balls: [['P2', 'reply']]},
    check: f => {
      assert.deepEqual(balls(f), [['P2', 'reply', 'derived']]);
      const [b] = f.all('SELECT id FROM balls');
      assert.equal(f.all(`SELECT count(*) n FROM evidence WHERE item_type='ball' AND item_id=?`, b.id)[0].n, 1);
      assert.equal(requestFor('P2', f.all('SELECT * FROM requests')[0]), 'awaiting_my_reply');
      assert.equal(requestFor('P1', f.all('SELECT * FROM requests')[0]), 'awaiting_their_reply');
    }},
  {id: 'req-03', tag: '依頼', title: '了承と同時に作られたタスクは依頼に結び付け、二重に作らない',
    phases: [
      {msgs: [[310, A, 'お疲れ様です'], [305, B, 'お疲れ様です'], [300, A, '見積書を送っていただけますか？']], runAgo: 290, ai: {requests: [ask]}},
      {msgs: [[200, B, '承知しました。金曜に送ります']],
        ai: {requests: [{op: 'accept', target: 'R1'}],
          tasks: [{title: '見積書の送付', assignee: 'P2', requester: 'P1', request: 'R1',
            due: {text: '金曜', date: '2027-01-01', certainty: 'inferred'}}]}}],
    check: f => {
      assert.deepEqual(requests(f), [{key: 'R1', status: 'accepted', task_id: 1, needs_confirmation: 0}]);
      assert.deepEqual(rows(f, 'SELECT key,due_date,stage,request_id FROM tasks'), [{key: 'T1', due_date: '2027-01-01', stage: 'accepted', request_id: 1}]);
    }},
  {id: 'req-04', tag: '依頼', title: '質問に答えたら回答済み、断られたら断りとして閉じる。タスクは作らない',
    phases: [
      {msgs: [[300, A, '会場の住所を教えてもらえますか？'], [299, A, '当日の受付もお願いできますか？']], runAgo: 290,
        ai: {requests: [{title: '会場の住所', requester: 'P1', addressee: 'P2', kind: 'question', evidence: ['m1']},
          {title: '当日の受付', requester: 'P1', addressee: 'P2', evidence: ['m2']}]}},
      {msgs: [[200, B, '架空市 1-2-3 です。受付はすみません、難しいです']],
        ai: {requests: [{op: 'answer', target: 'R1'}, {op: 'decline', target: 'R2'}]}}],
    expect: {tasks: [], balls: []},
    check: f => assert.deepEqual(requests(f).map(r => r.status), ['answered', 'declined'])},
  {id: 'req-05', tag: '依頼', title: '存在しない依頼への応答は要確認の事実にする',
    msgs: [[30, B, '承知しました']],
    ai: {requests: [{op: 'accept', target: 'R9', title: '何かの依頼'}]},
    expect: {tasks: [], facts: ['to_confirm']},
    check: f => assert.deepEqual(requests(f), [])},
  {id: 'req-06', tag: '依頼', title: '確信の低い了承は反映せず、返答待ちのまま要確認にする',
    phases: [
      {msgs: [[310, A, 'お疲れ様です'], [305, B, 'お疲れ様です'], [300, A, '見積書を送っていただけますか？']], runAgo: 290, ai: {requests: [ask]}},
      {msgs: [[200, B, 'うーん、たぶん']], ai: {requests: [{op: 'accept', target: 'R1', confidence: 0.4}]}}],
    expect: {tasks: []},
    check: f => assert.deepEqual(requests(f), [{key: 'R1', status: 'awaiting_reply', task_id: null, needs_confirmation: 1}])},
  {id: 'req-07', tag: 'タスク段階', title: '作業完了で完了扱い → 確認依頼で依頼者に返答のボール → 承認で確定',
    phases: [
      {msgs: [[400, A, '資料作成をお願いします'], [399, B, '承知しました']], runAgo: 390,
        ai: {tasks: [{title: '資料作成', assignee: 'P2', requester: 'P1'}]}},
      {msgs: [[300, B, '資料できました']], runAgo: 290, ai: {tasks: [{op: 'update', target: 'T1', event: 'work_done'}]}},
      {msgs: [[200, B, 'ご確認お願いします']], runAgo: 190, ai: {tasks: [{op: 'update', target: 'T1', event: 'request_review'}]}},
      {msgs: [[100, A, '確認しました。これで OK です']], ai: {tasks: [{op: 'update', target: 'T1', event: 'approve'}]}}],
    check: f => {
      assert.deepEqual(rows(f, 'SELECT stage,status FROM tasks'), [{stage: 'completed', status: 'done'}]);
      assert.deepEqual(balls(f), []);
      assert.deepEqual(rows(f, 'SELECT op FROM task_revisions ORDER BY id').map(r => r.op), ['create', 'update', 'complete', 'update', 'update']);
      const derived = f.all(`SELECT holder,kind,status FROM balls WHERE origin='derived'`).map(r => [r.holder, r.kind, r.status]);
      assert.deepEqual(derived, [['P1', 'reply', 'superseded']]);
    }},
  {id: 'req-08', tag: 'タスク段階', title: '段階が戻る報告は反映せず要確認にする（差し戻しは戻せる）',
    phases: [
      {msgs: [[400, A, '資料作成をお願いします'], [399, B, '承知しました']], runAgo: 390,
        ai: {tasks: [{title: '資料作成', assignee: 'P2', requester: 'P1'}]}},
      {msgs: [[300, B, 'ご確認お願いします']], runAgo: 290, ai: {tasks: [{op: 'update', target: 'T1', event: 'request_review'}]}},
      {msgs: [[200, B, '作業を始めました']], runAgo: 190, ai: {tasks: [{op: 'update', target: 'T1', event: 'start'}]}}],
    check: f => {
      assert.deepEqual(rows(f, 'SELECT stage,needs_confirmation FROM tasks'), [{stage: 'awaiting_review', needs_confirmation: 1}]);
      const t = f.all('SELECT * FROM tasks')[0];
      assert.equal(progressFor('P1', t), 'awaiting_my_review');
      assert.equal(progressFor('P2', t), 'awaiting_their_review');
    }},
  {id: 'req-09', tag: 'タスク段階', title: '差し戻しで作業中に戻り、依頼者から見ると報告待ち',
    phases: [
      {msgs: [[400, A, '資料作成をお願いします'], [399, B, '承知しました']], runAgo: 390,
        ai: {tasks: [{title: '資料作成', assignee: 'P2', requester: 'P1'}]}},
      {msgs: [[300, B, 'ご確認お願いします']], runAgo: 290, ai: {tasks: [{op: 'update', target: 'T1', event: 'request_review'}]}},
      {msgs: [[200, A, '2 ページ目を直してください']], ai: {tasks: [{op: 'update', target: 'T1', event: 'reopen'}]}}],
    check: f => {
      const t = f.all('SELECT * FROM tasks')[0];
      assert.deepEqual([t.stage, t.needs_confirmation, t.status], ['in_progress', 0, 'open']);
      assert.equal(progressFor('P1', t), 'awaiting_report');
      assert.equal(progressFor('P2', t), 'doing');
      assert.deepEqual(balls(f), []);
    }},
  {id: 'req-10', tag: '依頼', title: 'AI が同じ人に返答のボールを付けていれば、導出ボールを重ねない',
    msgs: [[40, A, 'お疲れ様です'], [35, B, 'お疲れ様です'], [30, A, '見積書を送っていただけますか？']],
    ai: {requests: [ask], balls: [{holder: 'P2', kind: 'reply', about: '見積依頼への返答'}]},
    check: f => assert.deepEqual(balls(f), [['P2', 'reply', 'ai']])},
  {id: 'req-10b', tag: '依頼', title: 'AI が作業のボールだけを付けた人には、返答待ちの返答のボールを足す',
    msgs: [[40, A, 'お疲れ様です'], [35, B, 'お疲れ様です'], [30, A, '見積書を送っていただけますか？']],
    ai: {requests: [ask], balls: [{holder: 'P2', kind: 'work', about: '見積書の送付'}]},
    check: f => assert.deepEqual(balls(f), [['P2', 'work', 'ai'], ['P2', 'reply', 'derived']])},
  {id: 'req-11', tag: '依頼', title: '依頼の発言が取消されたら、依頼と導出ボールを無効にする',
    phases: [
      {msgs: [[310, A, 'お疲れ様です'], [305, B, 'お疲れ様です'], [300, A, '見積書を送っていただけますか？']], runAgo: 290, ai: {requests: [{...ask, evidence: ['m3']}]}},
      {events: f => [f.unsend(200, f.ids[2])], respond: ok(analysis())}],
    expect: {calls: 1, balls: []},
    check: f => assert.deepEqual(requests(f).map(r => r.status), ['invalidated'])},
  {id: 'req-12', tag: '依頼', title: '同じ依頼を重ねて作らない',
    phases: [
      {msgs: [[310, A, 'お疲れ様です'], [305, B, 'お疲れ様です'], [300, A, '見積書を送っていただけますか？']], runAgo: 290, ai: {requests: [ask]}},
      {msgs: [[200, A, '見積書の件、よろしくお願いします']], ai: {requests: [ask]}}],
    check: f => assert.equal(requests(f).length, 1)},
  {id: 'req-13', tag: '依頼', title: '依頼のあとに相手が曖昧に応じていたら、返答待ちにせず要確認のタスクにする',
    msgs: [[30, A, 'SNS の投稿文、余裕あったらお願いしたいです'], [25, B, 'できたらやっときます！']],
    ai: {tasks: [{title: 'SNS の投稿文の作成', assignee: 'P2', requester: 'P1', commitment: false, evidence: ['m1']}]},
    expect: {tasks: [{title: 'SNS の投稿文の作成', commitment: 0, needs_confirmation: 1}], balls: []},
    check: f => assert.deepEqual(requests(f), [])},
  {id: 'req-14', tag: '依頼', title: '引き受けたタスクと同じ依頼を AI が依頼としても出したら、依頼は記録しない',
    msgs: [[30, A, 'バナーとチラシ、両方お願いできますか'], [25, B, '両方やります！']],
    ai: {tasks: [{title: 'バナー制作', assignee: 'P2', requester: 'P1'}, {title: 'チラシ制作', assignee: 'P2', requester: 'P1'}],
      requests: [{title: 'バナーとチラシの制作', requester: 'P1', addressee: 'P2'}, {op: 'accept', target: null, requester: 'P1', addressee: 'P2'}]},
    expect: {facts: []},
    check: f => {
      assert.deepEqual(requests(f), []);
      assert.deepEqual(f.all('SELECT key FROM tasks ORDER BY id').map(r => r.key), ['T1', 'T2']);
    }},
  {id: 'req-15', tag: '依頼', title: '同じ担当者・依頼者でも、内容の違う依頼が了承されたら別のタスクにする',
    phases: [
      {msgs: [[300, A, '見積書の作成お願いします'], [299, B, '了解です']], runAgo: 290,
        ai: {tasks: [{title: '見積書の作成', assignee: 'P2', requester: 'P1', evidence: ['m1', 'm2']}]}},
      {msgs: [[200, A, '別件ですが、請求書も作れますか？']], runAgo: 190,
        ai: {requests: [{title: '請求書の作成', requester: 'P1', addressee: 'P2'}]}},
      {msgs: [[100, B, 'はい、やります']], ai: {requests: [{op: 'accept', target: 'R1'}]}}],
    check: f => {
      assert.deepEqual(rows(f, 'SELECT key,title,assignee,requester,status FROM tasks ORDER BY id'), [
        {key: 'T1', title: '見積書の作成', assignee: 'P2', requester: 'P1', status: 'open'},
        {key: 'T2', title: '請求書の作成', assignee: 'P2', requester: 'P1', status: 'open'}]);
      assert.deepEqual(requests(f), [{key: 'R1', status: 'accepted', task_id: 2, needs_confirmation: 0}]);
    }},
  {id: 'req-15b', tag: '依頼', title: '了承と同じ発言から AI がタスクも作ったら、依頼からはタスクを重ねて作らない',
    phases: [
      {msgs: [[210, B, 'お疲れ様です'], [200, A, '請求書を作ってもらえますか？']], runAgo: 190,
        ai: {requests: [{title: '請求書の作成', requester: 'P1', addressee: 'P2', evidence: ['m2']}]}},
      {msgs: [[100, B, 'はい、やります']],
        ai: {tasks: [{title: '請求書を作る', assignee: 'P2', requester: 'P1', evidence: ['c2', 'm1']}],
          requests: [{op: 'accept', target: 'R1', evidence: ['m1']}]}}],
    check: f => {
      assert.deepEqual(f.all('SELECT key,title FROM tasks').map(r => [r.key, r.title]), [['T1', '請求書を作る']]);
      assert.deepEqual(requests(f).map(r => r.status), ['accepted']);
    }},
  {id: 'req-15c', tag: '依頼', title: '同じ解析で引き受けたタスクと別の発言の依頼は、同じ相手でも返答待ちとして残す',
    msgs: [[30, A, 'バナーお願いできますか'], [25, B, 'やります！'], [20, A, 'あと、来月のチラシもお願いできたりしますか？']],
    ai: {tasks: [{title: 'バナー制作', assignee: 'P2', requester: 'P1', evidence: ['m1', 'm2']}],
      requests: [{title: 'チラシ制作', requester: 'P1', addressee: 'P2', evidence: ['m3']}]},
    check: f => {
      assert.deepEqual(f.all('SELECT title FROM tasks').map(r => r.title), ['バナー制作']);
      assert.deepEqual(rows(f, 'SELECT title,status FROM requests'), [{title: 'チラシ制作', status: 'awaiting_reply'}]);
      assert.deepEqual(balls(f), [['P2', 'reply', 'derived']]);
    }},
  {id: 'req-16', tag: 'タスク段階', title: '取消・変更に commitment=false が付いていても、それだけでは要確認にしない',
    phases: [
      {msgs: [[300, A, 'チラシの制作お願いします'], [299, B, 'やります']], runAgo: 290,
        ai: {tasks: [{title: 'チラシ制作', assignee: 'P2', requester: 'P1'}]}},
      {msgs: [[200, A, 'チラシはなしで大丈夫になりました'], [199, B, '承知しました']],
        ai: {tasks: [{op: 'cancel', target: 'T1', commitment: false}]}}],
    check: f => assert.deepEqual(rows(f, 'SELECT status,stage,needs_confirmation FROM tasks'), [{status: 'cancelled', stage: 'cancelled', needs_confirmation: 0}])},
  {id: 'req-17', tag: 'タスク段階', title: '「送りました。ご確認ください」は完了扱いで、依頼者に返答のボールを導く（担当は書き換えない）',
    phases: [
      {msgs: [[300, A, 'ロゴデータ送ってもらえますか'], [299, B, '了解です']], runAgo: 290,
        ai: {tasks: [{title: 'ロゴデータの送付', assignee: 'P2', requester: 'P1'}]}},
      {msgs: [[200, B, 'ロゴデータ送りました！ご確認ください']], runAgo: 190,
        ai: {tasks: [{op: 'update', target: 'T1', event: 'work_done'},
          {op: 'update', target: 'T1', event: 'request_review', title: 'ロゴデータを確認してもらう', assignee: 'P1', requester: 'P2', commitment: false}],
          balls: [{holder: 'P1', kind: 'work', about: '確認'}]}},
      {msgs: [[100, A, '届きました、ありがとうございます']],
        respond: req => {
          assert.deepEqual(req.input.open_tasks.map(t => [t.key, t.stage]), [['T1', 'awaiting_review']]);
          return ok(analysis({tasks: [{op: 'update', target: 'T1', event: 'approve'}]}));
        }}],
    check: f => {
      assert.deepEqual(rows(f, 'SELECT title,assignee,requester,status,stage FROM tasks'),
        [{title: 'ロゴデータの送付', assignee: 'P2', requester: 'P1', status: 'done', stage: 'completed'}]);
      assert.deepEqual(f.all(`SELECT holder,kind,status FROM balls WHERE origin='derived'`).map(r => [r.holder, r.kind, r.status]),
        [['P1', 'reply', 'superseded']]);
    }},
  {id: 'req-18', tag: 'タスク段階', title: '作業完了・確認待ち・承認・差し戻しを区別でき、done でも確認待ちは未解決として取れる',
    phases: [
      {msgs: [[500, A, '資料・見積・請求書・議事録をお願いします'], [499, B, '全部やります']], runAgo: 490,
        ai: {tasks: ['資料', '見積', '請求書', '議事録'].map(title => ({title, assignee: 'P2', requester: 'P1', evidence: ['m1', 'm2']}))}},
      {msgs: [[400, B, '資料できました。見積と請求書も送ったのでご確認ください。議事録も送りました']], runAgo: 390,
        ai: {tasks: [{op: 'update', target: 'T1', event: 'work_done'}, {op: 'update', target: 'T2', event: 'request_review'},
          {op: 'update', target: 'T3', event: 'request_review'}, {op: 'update', target: 'T4', event: 'request_review'}]}},
      {msgs: [[300, A, '見積 OK です。請求書は宛名を直してください。議事録もこれで大丈夫です']],
        ai: {tasks: [{op: 'update', target: 'T2', event: 'approve'}, {op: 'update', target: 'T3', event: 'reopen'},
          {op: 'update', target: 'T4', event: 'approve'}]}}],
    check: f => {
      const tasks = rows(f, 'SELECT key,status,stage FROM tasks ORDER BY id');
      assert.deepEqual(tasks, [
        {key: 'T1', status: 'done', stage: 'work_done'}, {key: 'T2', status: 'done', stage: 'completed'},
        {key: 'T3', status: 'open', stage: 'in_progress'}, {key: 'T4', status: 'done', stage: 'completed'}]);
      assert.deepEqual(tasks.filter(isUnresolved).map(t => t.key), ['T1', 'T3']);
      assert.deepEqual(f.all(`SELECT key FROM tasks WHERE ${UNRESOLVED_TASK} ORDER BY id`).map(r => r.key), ['T1', 'T3']);
      assert.equal(progressFor('P1', {...tasks[0], assignee: 'P2', requester: 'P1'}), 'work_done');
      assert.equal(progressFor('P1', {...tasks[2], assignee: 'P2', requester: 'P1'}), 'awaiting_report');
      const events = f.all(`SELECT t.key, r.diff FROM task_revisions r JOIN tasks t ON t.id=r.task_id WHERE r.op='update' ORDER BY r.id`)
        .map(r => [r.key, JSON.parse(r.diff).event]);
      assert.deepEqual(events, [['T1', 'work_done'], ['T2', 'request_review'], ['T3', 'request_review'], ['T4', 'request_review'],
        ['T2', 'approve'], ['T3', 'reopen'], ['T4', 'approve']]);
    }},
  {id: 'req-18b', tag: 'タスク段階', title: '確認待ち（status=done）のタスクは次の解析の未完了タスクに渡り、依頼者に返答のボールが残る',
    phases: [
      {msgs: [[300, A, '資料お願いします'], [299, B, 'やります']], runAgo: 290,
        ai: {tasks: [{title: '資料作成', assignee: 'P2', requester: 'P1'}]}},
      {msgs: [[200, B, '資料送りました、ご確認ください']], runAgo: 190, ai: {tasks: [{op: 'update', target: 'T1', event: 'request_review'}]}},
      {msgs: [[100, A, '今日は外出なので明日見ます']],
        respond: req => {
          assert.deepEqual(req.input.open_tasks.map(t => [t.key, t.stage]), [['T1', 'awaiting_review']]);
          return ok(analysis());
        }}],
    check: f => {
      assert.deepEqual(rows(f, 'SELECT status,stage FROM tasks'), [{status: 'done', stage: 'awaiting_review'}]);
      assert.deepEqual(balls(f), [['P1', 'reply', 'derived']]);
    }}
];
