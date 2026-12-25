// 条件付きの約束（v0.3.0）の架空シナリオ。書式は scenarios.mjs と同じ。
import assert from 'node:assert/strict';
import {A, B} from '../helpers.mjs';
import {taskFor} from '../../src/core/views.js';

const msgs = said => [[30, A, '見積の資料をお送りする予定です'], [25, B, said]];
const task = o => ({title: '資料の確認', assignee: 'P2', requester: 'P1', evidence: ['m2'], ...o});
const row = f => ({...f.all('SELECT strength,trigger_text,due_text,needs_confirmation,commitment FROM tasks')[0]});

export const scenarios = [
  {id: 'cond-01', tag: '条件付き', title: '「資料が届いたら確認します」は条件付きの約束。条件があれば要確認にしない',
    msgs: msgs('資料が届いたら確認します'),
    ai: {tasks: [task({strength: 'conditional', trigger: '資料が届いたら'})]},
    check: f => {
      assert.deepEqual(row(f), {strength: 'conditional', trigger_text: '資料が届いたら', due_text: null, needs_confirmation: 0, commitment: 1});
      assert.equal(taskFor('P1', f.all('SELECT * FROM tasks')[0]).promise, 'conditional');
    }},
  {id: 'cond-02', tag: '条件付き', title: 'AI が条件を期限の原文にも入れても、条件が分かれば要確認にしない',
    msgs: msgs('資料が届いたら確認します'),
    ai: {tasks: [task({strength: 'conditional', trigger: '資料が届いたら', due: {text: '資料が届いたら', date: null, certainty: 'unknown'}})]},
    check: f => assert.equal(row(f).needs_confirmation, 0)},
  {id: 'cond-03', tag: '条件付き', title: '条件の分からない条件付きは要確認',
    msgs: msgs('状況次第で確認します'),
    ai: {tasks: [task({strength: 'conditional', trigger: null})]},
    check: f => assert.deepEqual([row(f).strength, row(f).needs_confirmation], ['conditional', 1])},
  {id: 'cond-04', tag: '条件付き', title: '「できたらやります」程度は tentative で要確認',
    msgs: msgs('できたら見ておきます'),
    ai: {tasks: [task({strength: 'tentative'})]},
    check: f => assert.deepEqual([row(f).strength, row(f).needs_confirmation], ['tentative', 1])},
  {id: 'cond-05', tag: '条件付き', title: '社交辞令と判定されたものはタスクにしない',
    msgs: msgs('また連絡しますね〜'),
    ai: {tasks: [task({title: '連絡', strength: 'social'})]},
    expect: {tasks: []}},
  {id: 'cond-06', tag: '条件付き', title: '条件付きでも時期をぼかす言い回しなら要確認',
    msgs: msgs('落ち着いたら、資料が届き次第確認します'),
    ai: {tasks: [task({strength: 'conditional', trigger: '資料が届き次第'})]},
    check: f => assert.equal(row(f).needs_confirmation, 1)},
  {id: 'cond-07', tag: '条件付き', title: '強さが無い出力は従来どおり（確定扱い、期限の原文だけなら要確認）',
    msgs: msgs('来週あたりに確認します'),
    ai: {tasks: [task({due: {text: '来週あたり', date: null, certainty: 'unknown'}})]},
    check: f => assert.deepEqual([row(f).strength, row(f).trigger_text, row(f).needs_confirmation], ['firm', null, 1])}
];
