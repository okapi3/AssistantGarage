// 依頼（返答待ち）とタスクの段階、そこから導くボール。解析の確定 batch に入れる文を返す。
const norm = s => String(s ?? '').replace(/\s+/g, '').toLowerCase();
const OPEN = `('received','awaiting_reply')`;
const CLOSE = {decline: 'declined', answer: 'answered', cancel: 'cancelled'};
const STAGE = {start: 'in_progress', work_done: 'work_done', request_review: 'awaiting_review', approve: 'completed', reopen: 'in_progress'};
const RANK = `CASE stage WHEN 'in_progress' THEN 1 WHEN 'work_done' THEN 2 WHEN 'awaiting_review' THEN 3 WHEN 'completed' THEN 4 ELSE 0 END`;
const RANKS = {in_progress: 1, work_done: 2, awaiting_review: 3, completed: 4};

const evidenceOf = (db, conversation, refs) => (type, table, where, args, list) => list.map(r => { const m = refs.get(r);
  return db.prepare(`INSERT OR IGNORE INTO evidence(item_type,item_id,conversation_id,mid,sent)
    SELECT ?,id,?,?,? FROM ${table} WHERE ${where}`).bind(type, conversation, m.mid, m.sent, ...args); });

// openRequests: 解析前の未対応の依頼。lastRequest / lastTask: 既存の最大番号（タスクは commitTasks の作成分を足す）。
export function commitRequests({db, now}, {conversation}, job, v, refs, openRequests, lastRequest, lastTask) {
  const q = (sql, ...a) => db.prepare(sql).bind(...a);
  const evidence = evidenceOf(db, conversation, refs);
  const request = `(SELECT id FROM requests WHERE conversation_id=? AND key=?)`;
  const revision = (key, op, diff) => q(`INSERT INTO request_revisions(request_id,job_id,op,diff,created)
    SELECT id,?,?,?,? FROM requests WHERE conversation_id=? AND key=?`, job, op, JSON.stringify(diff), now, conversation, key);
  const out = [q(`UPDATE tasks SET stage='accepted' WHERE job_id=? AND stage IS NULL`, job)];
  const seen = new Set(openRequests.map(r => norm(r.title) + '|' + r.addressee));
  let nr = lastRequest;
  let nt = lastTask + v.tasks.filter(t => t.key).length;

  for (const r of v.requests) {
    if (r.op === 'create') {
      const sig = norm(r.title) + '|' + r.addressee;
      if (seen.has(sig)) continue;
      seen.add(sig);
      const key = 'R' + ++nr;
      out.push(q(`INSERT INTO requests(conversation_id,job_id,key,title,requester,addressee,kind,status,confidence,needs_confirmation,created,updated)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, conversation, job, key, r.title, r.requester, r.addressee, r.kind,
        r.addressee ? 'awaiting_reply' : 'received', r.confidence, r.needsConfirmation ? 1 : 0, now, now),
      revision(key, 'create', {title: r.title, requester: r.requester, addressee: r.addressee, kind: r.kind}),
      ...evidence('request', 'requests', 'conversation_id=? AND key=?', [conversation, key], r.evidence));
      continue;
    }
    // 確信の低い応答は反映せず、要確認として記録だけ残す。
    if (r.needsConfirmation) out.push(
      q(`UPDATE requests SET needs_confirmation=1,updated=? WHERE conversation_id=? AND key=? AND status IN ${OPEN}`, now, conversation, r.target),
      revision(r.target, r.op, {proposed: true}));
    else if (r.op === 'accept') {
      out.push(q(`UPDATE requests SET status='accepted',updated=? WHERE conversation_id=? AND key=? AND status IN ${OPEN}`, now, conversation, r.target),
        revision(r.target, 'accept', {}));
      // 作業を伴う依頼で、同じ解析にタスクが無ければ依頼からタスクを作る。
      const linked = v.tasks.some(t => t.key && t.request === r.target);
      const kind = openRequests.find(x => x.key === r.target)?.kind;
      if (!linked && kind === 'task') {
        const key = 'T' + ++nt;
        out.push(q(`INSERT INTO tasks(conversation_id,job_id,key,title,assignee,requester,due_certainty,commitment,confidence,
            needs_confirmation,stage,request_id,created,updated)
          SELECT conversation_id,?,?,title,addressee,requester,'unknown',1,?,0,'accepted',id,?,? FROM requests WHERE conversation_id=? AND key=?`,
          job, key, r.confidence, now, now, conversation, r.target),
        q(`INSERT INTO task_revisions(task_id,job_id,op,diff,created) SELECT id,?,'create',?,? FROM tasks WHERE conversation_id=? AND key=?`,
          job, JSON.stringify({request: r.target}), now, conversation, key),
        q(`UPDATE requests SET task_id=(SELECT id FROM tasks WHERE conversation_id=? AND key=?) WHERE conversation_id=? AND key=?`,
          conversation, key, conversation, r.target),
        ...evidence('task', 'tasks', 'conversation_id=? AND key=?', [conversation, key], r.evidence));
      }
    } else out.push(
      q(`UPDATE requests SET status=?,updated=? WHERE conversation_id=? AND key=? AND status IN ${OPEN}`, CLOSE[r.op], now, conversation, r.target),
      revision(r.target, r.op, {}));
    out.push(...evidence('request', 'requests', 'conversation_id=? AND key=?', [conversation, r.target], r.evidence));
  }

  for (const t of v.tasks) {
    // タスクを依頼に結び付け、依頼は引き受け済みにする。
    if (t.key && t.request) out.push(
      q(`UPDATE tasks SET request_id=${request} WHERE conversation_id=? AND key=?`, conversation, t.request, conversation, t.key),
      q(`UPDATE requests SET status='accepted',task_id=(SELECT id FROM tasks WHERE conversation_id=? AND key=?),updated=?
        WHERE conversation_id=? AND key=? AND task_id IS NULL AND status IN ('received','awaiting_reply','accepted')`,
        conversation, t.key, now, conversation, t.request));
    if (t.op === 'create' || t.needsConfirmation) continue;
    if (t.op === 'complete' || t.op === 'cancel') {
      out.push(q(`UPDATE tasks SET stage=?,updated=? WHERE conversation_id=? AND key=? AND status=?`,
        t.op === 'complete' ? 'completed' : 'cancelled', now, conversation, t.target, t.op === 'complete' ? 'done' : 'cancelled'));
      continue;
    }
    const stage = STAGE[t.event];
    if (!stage) continue;
    // 段階は前にだけ進める。差し戻し以外で戻る報告は反映せず要確認にする。
    const min = t.event === 'reopen' ? 99 : RANKS[stage];
    out.push(q(`UPDATE tasks SET stage=CASE WHEN ${RANK}<=? THEN ? ELSE stage END,
        needs_confirmation=CASE WHEN ${RANK}<=? THEN needs_confirmation ELSE 1 END,
        status=CASE WHEN ${RANK}<=? AND ?='completed' THEN 'done' ELSE status END,updated=?
        WHERE conversation_id=? AND key=? AND status='open'`,
      min, stage, min, min, stage, now, conversation, t.target));
    if (t.event === 'approve') out.push(q(`INSERT INTO task_revisions(task_id,job_id,op,diff,created)
      SELECT id,?,'complete',?,? FROM tasks WHERE conversation_id=? AND key=? AND status='done'`,
      job, JSON.stringify({event: 'approve'}), now, conversation, t.target));
  }
  return out;
}

// 返答待ちの依頼は依頼された人に、確認待ちのタスクは依頼者に、返答のボールを導く。
// AI が同じ人に返答・作業のボールを付けていれば重ねない。導いたボールは解析のたびに作り直す。
export function deriveBalls({db, now}, {conversation}, job) {
  const q = (sql, ...a) => db.prepare(sql).bind(...a);
  const noAiReply = holder => `NOT EXISTS (SELECT 1 FROM balls b WHERE b.conversation_id=? AND b.status='active'
    AND b.origin='ai' AND b.kind IN ('reply','work') AND b.holder=${holder})`;
  const copy = (type, offset) => q(`INSERT OR IGNORE INTO evidence(item_type,item_id,conversation_id,mid,sent)
    SELECT 'ball',b.id,e.conversation_id,e.mid,e.sent FROM balls b JOIN evidence e ON e.item_type=? AND e.item_id=b.seq-?
    WHERE b.job_id=? AND b.origin='derived' AND b.seq>? AND b.seq<?`, type, offset, job, offset, offset + 1000000);
  return [
    q(`UPDATE balls SET status='superseded',updated=? WHERE conversation_id=? AND status='active' AND origin='derived'`, now, conversation),
    q(`INSERT INTO balls(conversation_id,job_id,seq,holder,kind,about,confidence,origin,created,updated)
      SELECT conversation_id,?,1000000+id,addressee,'reply',title,confidence,'derived',?,? FROM requests r
      WHERE conversation_id=? AND status='awaiting_reply' AND addressee IS NOT NULL AND ${noAiReply('r.addressee')}`,
      job, now, now, conversation, conversation),
    q(`INSERT INTO balls(conversation_id,job_id,seq,holder,kind,about,confidence,origin,created,updated)
      SELECT conversation_id,?,2000000+id,requester,'reply',title,confidence,'derived',?,? FROM tasks t
      WHERE conversation_id=? AND status='open' AND stage='awaiting_review' AND requester IS NOT NULL AND ${noAiReply('t.requester')}`,
      job, now, now, conversation, conversation),
    copy('request', 1000000), copy('task', 2000000)];
}
