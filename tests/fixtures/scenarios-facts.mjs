// 事実の版管理（v0.3.0）の架空シナリオ。書式は scenarios.mjs と同じ。
import assert from 'node:assert/strict';
import {A, B, analysis, ok} from '../helpers.mjs';

export const scenarios = [
  {id: 'factv-01', tag: '事実の版', title: '17:30 で予約 → 17:00 に変更できますか → 変更できた。現在値は 17:00 だけ',
    phases: [
      {msgs: [[300, A, '懇親会、17:30 で予約済みです']], runAgo: 290,
        ai: {facts: [{kind: 'schedule', op: 'assert', label: '懇親会の予約時刻', text: '懇親会は 17:30 で予約済み', value: '17:30'}]}},
      {msgs: [[200, B, '17:00 に変更できますか？']], runAgo: 190,
        respond: req => {
          assert.deepEqual(req.input.open_facts, [{key: 'F1', kind: 'schedule', label: '懇親会の予約時刻', current: '17:30', proposed: null}]);
          return ok(analysis({facts: [{kind: 'schedule', op: 'propose', target: 'F1', text: '17:00 への変更の打診', value: '17:00'}]}));
        }},
      {msgs: [[100, A, '変更できました！']],
        respond: req => {
          assert.deepEqual(req.input.open_facts[0], {key: 'F1', kind: 'schedule', label: '懇親会の予約時刻', current: '17:30', proposed: '17:00'});
          return ok(analysis({facts: [{kind: 'schedule', op: 'confirm', target: 'F1', text: '懇親会は 17:00 に変更', value: null}]}));
        }}],
    check: f => {
      assert.deepEqual(currentFacts(f), [['F1', '17:00']]);
      assert.deepEqual(f.all('SELECT value,state FROM facts ORDER BY id').map(r => [r.value, r.state]),
        [['17:30', 'superseded'], ['17:00', 'superseded'], ['17:00', 'confirmed']]);
      const [old] = f.all('SELECT superseded_by FROM facts WHERE id=1');
      assert.equal(old.superseded_by, 3);
    }},
  {id: 'factv-02', tag: '事実の版', title: '変更の提案だけでは現在値を変えない',
    phases: [
      {msgs: [[300, A, '打ち合わせは 12/24 14 時で確定です']], runAgo: 290,
        ai: {facts: [{kind: 'schedule', op: 'assert', label: '打ち合わせの日時', text: '打ち合わせ', value: '2026-12-24 14:00'}]}},
      {msgs: [[100, B, '15 時にずらせたりしますか？']],
        ai: {facts: [{kind: 'schedule', op: 'propose', target: 'F1', text: '15 時への変更の打診', value: '2026-12-24 15:00'}]}}],
    check: f => {
      assert.deepEqual(currentFacts(f), [['F1', '2026-12-24 14:00']]);
      assert.deepEqual(f.all(`SELECT value FROM facts WHERE state='proposed'`).map(r => r.value), ['2026-12-24 15:00']);
    }},
  {id: 'factv-03', tag: '事実の版', title: '断られた提案は rejected にし、現在値は元のまま',
    phases: [
      {msgs: [[300, A, '会場は架空ホール A です'], [295, B, 'B に変えられますか？']], runAgo: 290,
        ai: {facts: [{kind: 'place', op: 'assert', label: '会場', text: '会場', value: '架空ホール A'},
          {kind: 'place', op: 'propose', label: '会場', text: '会場変更の打診', value: '架空ホール B', evidence: ['m2']}]}},
      {msgs: [[100, A, 'すみません、B は空いていませんでした']],
        ai: {facts: [{kind: 'place', op: 'reject', target: 'F1', text: '会場変更は不可'}]}}],
    check: f => {
      assert.deepEqual(currentFacts(f), [['F1', '架空ホール A']]);
      assert.deepEqual(f.all('SELECT value,state FROM facts ORDER BY id').map(r => [r.value, r.state]),
        [['架空ホール A', 'confirmed'], ['架空ホール B', 'rejected']]);
    }},
  {id: 'factv-04', tag: '事実の版', title: '対象が分からない確定は現在値を変えず要確認にする',
    msgs: [[30, A, 'あの件、変更で確定です']],
    ai: {facts: [{kind: 'schedule', op: 'confirm', target: 'F9', text: '何かの日程が変更で確定', value: '2027-01-08'}]},
    expect: {facts: ['to_confirm']},
    check: f => assert.deepEqual({...f.all('SELECT needs_confirmation n, subject_id s FROM facts')[0]}, {n: 1, s: null})},
  {id: 'factv-05', tag: '事実の版', title: '確信の低い確定は提案として扱う',
    phases: [
      {msgs: [[300, A, 'お見積りは 30 万円です']], runAgo: 290,
        ai: {facts: [{kind: 'amount', op: 'assert', label: '見積金額', text: '見積金額', value: '30万円'}]}},
      {msgs: [[100, A, '25 万円くらいになるかも']],
        ai: {facts: [{kind: 'amount', op: 'confirm', target: 'F1', text: '見積金額の変更', value: '25万円', confidence: 0.5}]}}],
    check: f => assert.deepEqual(currentFacts(f), [['F1', '30万円']])},
  {id: 'factv-06', tag: '事実の版', title: '対象名が同じ新規の事実は同じ対象の変更として扱う',
    phases: [
      {msgs: [[300, A, '撮影場所はスタジオ架空 A です']], runAgo: 290,
        ai: {facts: [{kind: 'place', op: 'assert', label: '撮影場所', text: '撮影場所', value: 'スタジオ架空 A'}]}},
      {msgs: [[100, A, '撮影場所はスタジオ架空 B に変わりました']],
        ai: {facts: [{kind: 'place', op: 'assert', label: '撮影 場所', text: '撮影場所の変更', value: 'スタジオ架空 B'}]}}],
    check: f => {
      assert.deepEqual(currentFacts(f), [['F1', 'スタジオ架空 B']]);
      assert.equal(f.all('SELECT count(*) n FROM fact_subjects')[0].n, 1);
    }},
  {id: 'factv-07', tag: '事実の版', title: '変更を確定した発言が取消されたら、元の値を現在値に戻す',
    phases: [
      {msgs: [[300, A, '納期は 1/8 です']], runAgo: 290,
        ai: {facts: [{kind: 'deadline', op: 'assert', label: '納期', text: '納期', value: '2027-01-08'}]}},
      {msgs: [[100, A, '納期 1/15 に延びました']], runAgo: 90,
        ai: {facts: [{kind: 'deadline', op: 'confirm', target: 'F1', text: '納期延長', value: '2027-01-15'}]}},
      {events: f => [f.unsend(60, f.ids[1])], respond: ok(analysis())}],
    expect: {calls: 2},
    check: f => {
      assert.deepEqual(currentFacts(f), [['F1', '2027-01-08']]);
      assert.equal(f.all('SELECT status FROM facts WHERE id=2')[0].status, 'invalidated');
    }},
  {id: 'factv-08', tag: '事実の版', title: '決定事項は版管理せず従来どおり追加する',
    msgs: [[30, A, 'デザインは B 案で決定です']],
    ai: {facts: [{kind: 'decision', op: 'assert', label: 'デザイン', text: 'デザインは B 案'}]},
    check: f => assert.deepEqual({...f.all('SELECT subject_id, state FROM facts')[0]}, {subject_id: null, state: 'confirmed'})}
];

function currentFacts(f) {
  return f.all(`SELECT s.key, coalesce(x.value, x.text) v FROM facts x JOIN fact_subjects s ON s.id=x.subject_id
    WHERE x.status='active' AND x.state='confirmed' ORDER BY s.key, x.id`).map(r => [r.key, r.v]);
}
