import {commitStrength} from './commitments.js';
import {createProvider} from '../ai/provider.js';
import * as budget from '../budget/budget.js';
import {hashId} from './privacy.js';
import {restoreFacts} from './facts.js';
import {buildRequest} from './prompt.js';
import {validateAnalysis} from './validate.js';
import {commitRequests, deriveBalls} from './requests.js';
import {UNRESOLVED_TASK} from './views.js';

const MIN = 60000;
export const RULES = {quietMs: 5 * MIN, maxPending: 30, maxWaitMs: 30 * MIN};
export const LIMITS = {lease: 10 * MIN, timeout: 60000, retry: [5 * MIN, 15 * MIN, 60 * MIN],
  attempts: 3, perRun: 2, batch: 60, context: 10, budgetWait: 60 * MIN};
const analyzed = [['task', 'tasks'], ['fact', 'facts'], ['ball', 'balls'], ['summary', 'summaries'], ['request', 'requests']];
const saving = `coalesce((SELECT action FROM control k WHERE k.gid=c.external_key AND k.at<=?
  ORDER BY k.at DESC, k.action='stop' DESC LIMIT 1),'start')='start'`;
// 解析してよい会話: AI 有効・paused 以外・退出していない・/asista stop 中でない。
const eligible = `c.channel='line' AND c.ai_enabled=1 AND c.mode!='paused'
  AND EXISTS (SELECT 1 FROM room r WHERE r.gid=c.external_key AND r.stopped IS NULL) AND ${saving}`;
// 件数・ID・エラーコードだけを記録し、本文や個人情報は出さない。
const log = fields => console.log(JSON.stringify({event: 'analysis', ...fields}));

export async function runAnalysis(env, now, deps = {}) {
  const db = env.DB;
  const s = await budget.settings(db);
  const on = s.enabled && env.AI_ENABLED === 'true';
  // AI が無効な会話・全体停止中・退出済みの未解析発言は、後からまとめて送らないよう対象外にする。
  await db.prepare(`UPDATE memory SET job=0 WHERE job IS NULL AND (?=0 OR gid NOT IN (
      SELECT external_key FROM conversations WHERE channel='line' AND ai_enabled=1 AND mode!='paused')
      OR gid IN (SELECT gid FROM room WHERE stopped IS NOT NULL))`).bind(on ? 1 : 0).run();
  // 解析してはいけない会話の再試行待ちジョブは取り消し、その発言も後から送らない（再開しても実行しない）。
  const stale = `status='retry' AND (?=0 OR conversation_id NOT IN (SELECT c.id FROM conversations c WHERE ${eligible}))`;
  await db.batch([
    db.prepare(`UPDATE memory SET job=0 WHERE job IN (SELECT id FROM analysis_jobs WHERE ${stale})`).bind(on ? 1 : 0, now),
    db.prepare(`UPDATE analysis_jobs SET status='failed',error_code='stopped',finished=? WHERE ${stale}`).bind(now, on ? 1 : 0, now)]);
  if (!on) return {skipped: 'disabled'};
  const provider = deps.provider ?? createProvider(env);
  if (!provider) return {skipped: 'no_provider'};
  if (!env.ID_HASH_KEY) return {skipped: 'no_hash_key'};
  const model = env.AI_MODEL || 'gpt-6-luna';
  const p = await budget.price(db, provider.name, model, now);
  if (!p) return {skipped: 'no_price'};
  const maxOutput = Math.min(Number(env.AI_MAX_OUTPUT_TOKENS) || 2000, 8000);
  if (await budget.remaining(db, now, s) < budget.estimateCost(p, 2000, maxOutput)) return {skipped: 'budget'};

  // ロックが切れたまま残った実行中ジョブは再試行に回す。
  await db.prepare(`UPDATE analysis_jobs SET status='retry', next_retry_at=? WHERE status='running'
    AND conversation_id IN (SELECT id FROM conversations WHERE lease_until IS NULL OR lease_until<?)`).bind(now, now).run();
  const {results: retries} = await db.prepare(`SELECT j.id, j.attempt, c.id AS conversation, c.external_key AS gid
    FROM analysis_jobs j JOIN conversations c ON c.id=j.conversation_id
    WHERE j.status='retry' AND j.next_retry_at<=? AND ${eligible} ORDER BY j.next_retry_at LIMIT ?`)
    .bind(now, now, LIMITS.perRun).all();
  const {results: fresh} = await db.prepare(`SELECT c.id AS conversation, c.external_key AS gid
    FROM conversations c JOIN memory m ON m.job IS NULL AND m.gid=c.external_key AND m.withdrawn=0
    WHERE ${eligible} AND NOT EXISTS (SELECT 1 FROM analysis_jobs j WHERE j.conversation_id=c.id AND j.status IN ('running','retry'))
    GROUP BY c.id HAVING count(*)>=? OR ?-max(m.sent)>=? OR ?-min(m.sent)>=?
    ORDER BY min(m.sent) LIMIT ?`)
    .bind(now, RULES.maxPending, now, RULES.quietMs, now, RULES.maxWaitMs, LIMITS.perRun).all();

  const ctx = {db, env, now, provider, model, p, s, maxOutput};
  const done = [];
  for (const target of [...retries, ...fresh].slice(0, LIMITS.perRun)) {
    const r = await analyze(ctx, target);
    log(r);
    done.push(r);
    if (r.status === 'budget') break;
  }
  return {jobs: done};
}

async function analyze(ctx, target) {
  const {db, env, now, provider, model, p, s, maxOutput} = ctx;
  const q = (sql, ...a) => db.prepare(sql).bind(...a);
  const conversation = target.conversation, token = crypto.randomUUID();
  const lock = await q(`UPDATE conversations SET lease_until=?,lease_token=? WHERE id=? AND (lease_until IS NULL OR lease_until<?)`,
    now + LIMITS.lease, token, conversation, now).run();
  if (lock.meta.changes !== 1) return {conversation, status: 'locked'};
  const unlock = q(`UPDATE conversations SET lease_until=NULL,lease_token=NULL WHERE id=? AND lease_token=?`, conversation, token);
  let job = target.id ?? null;
  const attempt = (target.attempt ?? 0) + 1;
  try {
    if (job) await q(`UPDATE analysis_jobs SET status='running',attempt=? WHERE id=?`, attempt, job).run();
    else {
      job = (await q(`INSERT INTO analysis_jobs(conversation_id,status,attempt,created) VALUES(?,'running',1,?) RETURNING id`,
        conversation, now).first()).id;
      // ここで対象を確定する。処理中に届いた発言は job IS NULL のまま次の回に回る。
      await q(`UPDATE memory SET job=? WHERE gid=? AND mid IN (SELECT mid FROM memory
        WHERE gid=? AND job IS NULL AND withdrawn=0 ORDER BY sent, mid LIMIT ?)`, job, target.gid, target.gid, LIMITS.batch).run();
    }
    const {results: messages} = await q(`SELECT mid,sent,sender,body FROM memory
      WHERE gid=? AND job=? AND withdrawn=0 ORDER BY sent, mid`, target.gid, job).all();
    if (!messages.length) {
      await db.batch([q(`UPDATE analysis_jobs SET status='done',finished=?,msg_count=0 WHERE id=?`, now, job), unlock]);
      return {conversation, job, status: 'empty'};
    }
    // 文脈は解析済み（job>0）の発言だけを使う。解析対象外（job=0）の発言は外部に送らない。
    const {results: recent} = await q(`SELECT mid,sent,sender,body FROM memory
      WHERE gid=? AND job>0 AND job!=? AND withdrawn=0 AND sent<=? ORDER BY sent DESC LIMIT ?`,
      target.gid, job, messages[0].sent, LIMITS.context).all();
    const context = recent.reverse();
    const summary = await q(`SELECT topic,situation,decided,unresolved FROM summaries
      WHERE conversation_id=? AND status='active' ORDER BY id DESC LIMIT 1`, conversation).first();
    const {results: requests} = await q(`SELECT key,title,requester,addressee,kind,status FROM requests
      WHERE conversation_id=? AND status IN ('received','awaiting_reply') ORDER BY updated DESC LIMIT 30`, conversation).all();
    const {results: tasks} = await q(`SELECT key,title,assignee,requester,due_date,due_text,stage FROM tasks
      WHERE conversation_id=? AND ${UNRESOLVED_TASK}
      ORDER BY updated DESC LIMIT 30`, conversation).all();
    const {results: facts} = await q(`SELECT s.key,s.kind,s.label,
        (SELECT coalesce(value,text) FROM facts f WHERE f.subject_id=s.id AND f.status='active' AND f.state='confirmed' ORDER BY f.id DESC LIMIT 1) AS current,
        (SELECT coalesce(value,text) FROM facts f WHERE f.subject_id=s.id AND f.status='active' AND f.state='proposed' ORDER BY f.id DESC LIMIT 1) AS proposed
      FROM fact_subjects s WHERE s.conversation_id=? AND EXISTS (SELECT 1 FROM facts f WHERE f.subject_id=s.id
        AND f.status='active' AND f.state IN ('confirmed','proposed')) ORDER BY s.updated DESC LIMIT 30`, conversation).all();
    const aliasOf = await aliases(ctx, conversation, [...context, ...messages]);
    const req = buildRequest({
      now, messages, context, summary,
      facts,
      tasks,
      requests,
      aliasOf, maxChars: Number(env.AI_MAX_INPUT_CHARS) || 16000
    });
    await q(`UPDATE analysis_jobs SET msg_count=?,first_sent=?,last_sent=? WHERE id=?`,
      messages.length, messages[0].sent, messages.at(-1).sent, job).run();

    const estimate = budget.estimateCost(p, budget.estimateTokens(req.chars), maxOutput);
    const taken = await budget.reserve(db, now, estimate, s);
    if (!taken) {
      // 予算待ちは試行回数に数えない。
      await db.batch([q(`UPDATE analysis_jobs SET status='retry',attempt=?,next_retry_at=?,error_code='budget' WHERE id=?`,
        attempt - 1, now + LIMITS.budgetWait, job), unlock]);
      return {conversation, job, status: 'budget'};
    }
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), LIMITS.timeout);
    let res;
    try {
      res = await provider.analyze({model, system: req.system, input: req.input, schema: req.schema,
        maxOutputTokens: maxOutput, effort: env.AI_EFFORT || 'low', signal: abort.signal});
    } catch {
      res = {status: 'error', retryable: true, usage: null, errorCode: 'provider_exception'};
    } finally { clearTimeout(timer); }
    // 課金量が不明なとき（タイムアウト等）は、予約額を使ったものとして扱う。
    const u = res.usage;
    const actual = u ? budget.cost(p, u) : estimate;
    const accounting = [
      q(`INSERT INTO ai_usage(job_id,conversation_id,provider,model,input_tokens,cached_tokens,cache_write_tokens,
          output_tokens,reasoning_tokens,cost_usd,estimated,status,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        job, conversation, provider.name, String(res.model || model).slice(0, 60), u?.input ?? 0, u?.cachedInput ?? 0,
        u?.cacheWrite ?? 0, u?.output ?? 0, u?.reasoning ?? 0, actual, u ? 0 : 1, res.status, now),
      ...budget.settle(db, taken, estimate, actual)];

    // 解析中に停止されたら、費用だけ精算して結果は保存しない。対象の発言も後から送らない。
    const still = await q(`SELECT 1 FROM conversations c WHERE c.id=? AND ${eligible}
      AND EXISTS (SELECT 1 FROM ai_settings WHERE key='enabled' AND value='1')`, conversation, now).first();
    if (!still) {
      await db.batch([...accounting, q(`UPDATE memory SET job=0 WHERE gid=? AND job=?`, target.gid, job),
        q(`UPDATE analysis_jobs SET status='failed',error_code='stopped',finished=? WHERE id=?`, now, job), unlock]);
      return {conversation, job, status: 'stopped'};
    }

    if (res.status === 'ok') {
      const v = validateAnalysis(res.data, {
        openRequests: requests,
        refs: req.refs, aliases: new Set(req.input.participants),
        openFacts: facts,
        openKeys: new Set(tasks.map(t => t.key))
      });
      const {n: nr} = await q(`SELECT coalesce(max(CAST(substr(key,2) AS INTEGER)),0) AS n FROM requests WHERE conversation_id=?`, conversation).first();
      const {n} = await q(`SELECT coalesce(max(CAST(substr(key,2) AS INTEGER)),0) AS n FROM tasks WHERE conversation_id=?`, conversation).first();
      const {n: nf} = await q(`SELECT coalesce(max(CAST(substr(key,2) AS INTEGER)),0) AS n FROM fact_subjects WHERE conversation_id=?`, conversation).first();
      try {
        await db.batch([
          q('INSERT INTO analysis_commits(job_id) VALUES(?)', job),
          ...commitSummary(ctx, target, job, v, req.refs),
          ...commitFacts(ctx, target, job, v, req.refs, nf),
          ...commitTasks(ctx, target, job, v, req.refs, tasks, n),
          ...commitRequests(ctx, target, job, v, req.refs, requests, nr, n),
          ...invalidateWithdrawn(ctx, target),
          ...restoreFacts(db, now),
          ...accounting,
          ...deriveBalls(ctx, target, job),
          q(`UPDATE analysis_jobs SET status='done',finished=?,error_code=NULL WHERE id=?`, now, job),
          ...commitStrength(ctx, target, v),
          unlock
        ]);
        return {conversation, job, status: 'done', dropped: v.dropped, suspicious: v.suspicious.length};
      } catch {
        return await fail(ctx, conversation, job, attempt, true, 'commit', accounting, unlock);
      }
    }
    return await fail(ctx, conversation, job, attempt, res.retryable, res.errorCode || res.status, accounting, unlock);
  } catch {
    if (job) return await fail(ctx, conversation, job, attempt, true, 'internal', [], unlock);
    await unlock.run();
    return {conversation, status: 'error', code: 'internal'};
  }
}

// 再試行は 5 分・15 分・60 分後の最大 3 回まで。それ以上は failed にして止める（無限再試行しない）。
async function fail({db, now}, conversation, job, attempt, retryable, code, accounting, unlock) {
  const retry = retryable && attempt < LIMITS.attempts;
  await db.batch([...accounting, db.prepare(`UPDATE analysis_jobs SET status=?,next_retry_at=?,error_code=?,finished=? WHERE id=?`)
    .bind(retry ? 'retry' : 'failed', retry ? now + LIMITS.retry[attempt - 1] : null, String(code).slice(0, 60), retry ? null : now, job),
    unlock]);
  return {conversation, job, status: retry ? 'retry' : 'failed', code};
}

// 送信者をグループ内の仮名（P1, P2 …）に置き換える。保存するのは ID の HMAC だけ。
async function aliases({db, env, now}, conversation, rows) {
  const {results} = await db.prepare('SELECT alias,id_hash FROM participants WHERE conversation_id=?').bind(conversation).all();
  const known = new Map(results.map(r => [r.id_hash, r.alias]));
  const bySender = new Map(), inserts = [];
  for (const sender of new Set(rows.map(r => r.sender).filter(Boolean))) {
    const h = await hashId(env.ID_HASH_KEY, 'line', sender);
    if (!known.has(h)) {
      known.set(h, 'P' + (known.size + 1));
      inserts.push(db.prepare('INSERT OR IGNORE INTO participants(conversation_id,alias,id_hash,first_seen) VALUES(?,?,?,?)')
        .bind(conversation, known.get(h), h, now));
    }
    bySender.set(sender, known.get(h));
  }
  if (inserts.length) await db.batch(inserts);
  return sender => bySender.get(sender) ?? 'unknown';
}

const norm = s => String(s ?? '').replace(/\s+/g, '').toLowerCase();

const evidenceOf = (db, conversation, refs) => (type, table, where, args, list) => list.map(r => { const m = refs.get(r);
  return db.prepare(`INSERT OR IGNORE INTO evidence(item_type,item_id,conversation_id,mid,sent)
    SELECT ?,id,?,?,? FROM ${table} WHERE ${where}`).bind(type, conversation, m.mid, m.sent, ...args); });

// 確定は 1 回の batch で行う。analysis_commits の主キーで同じジョブの二重確定を拒否する。
function commitSummary({db, now}, {conversation}, job, v, refs) {
  const q = (sql, ...a) => db.prepare(sql).bind(...a);
  const evidence = evidenceOf(db, conversation, refs);
  const out = [];
  if (v.summary) out.push(
    q(`UPDATE summaries SET status='superseded',updated=? WHERE conversation_id=? AND status='active'`, now, conversation),
    q(`INSERT INTO summaries(conversation_id,job_id,seq,topic,situation,decided,unresolved,created,updated)
      VALUES(?,?,0,?,?,?,?,?,?)`, conversation, job, v.summary.topic, v.summary.situation,
      JSON.stringify(v.summary.decided), JSON.stringify(v.summary.unresolved), now, now),
    ...evidence('summary', 'summaries', 'job_id=? AND seq=0', [job], v.summary.evidence));
  if (v.balls.length) out.push(q(`UPDATE balls SET status='superseded',updated=? WHERE conversation_id=? AND status='active'`, now, conversation));
  v.balls.forEach((b, i) => out.push(
    q(`INSERT INTO balls(conversation_id,job_id,seq,holder,kind,about,confidence,created,updated) VALUES(?,?,?,?,?,?,?,?,?)`,
      conversation, job, i, b.holder, b.kind, b.about, b.confidence, now, now),
    ...evidence('ball', 'balls', 'job_id=? AND seq=?', [job, i], b.evidence)));
  return out;
}

// 事実は版で残す。確定の変更は同じ対象の確定版を superseded にし（置き換えた版を superseded_by に記録）、
// 提案は現在値を変えない。却下・取り下げは未確定の提案だけを閉じる。
function commitFacts({db, now}, {conversation}, job, v, refs, lastKey) {
  const q = (sql, ...a) => db.prepare(sql).bind(...a);
  const evidence = evidenceOf(db, conversation, refs);
  const subject = `(SELECT id FROM fact_subjects WHERE conversation_id=? AND key=?)`;
  const out = [];
  let n = lastKey;
  const made = new Map();
  v.facts.forEach((f0, i) => {
    let f = f0, key = f.target;
    // 同じ解析の中で先に作った対象と同名なら、その対象の版として扱う。
    const sig = f.kind + '|' + norm(f.label);
    if (f.label && !key && made.has(sig)) {
      key = made.get(sig);
      if (f.op === 'assert') f = {...f, op: f.needs_confirmation ? 'propose' : 'confirm'};
    }
    if (f.label && !key) {
      key = 'F' + ++n;
      made.set(sig, key);
      out.push(q(`INSERT INTO fact_subjects(conversation_id,key,kind,label,created,updated) VALUES(?,?,?,?,?,?)`,
        conversation, key, f.kind, f.label, now, now));
    }
    if (f.op === 'reject' || f.op === 'withdraw') {
      out.push(q(`UPDATE facts SET state=?,updated=? WHERE subject_id=${subject} AND status='active' AND state='proposed'`,
        f.op === 'reject' ? 'rejected' : 'withdrawn', now, conversation, key));
      return;
    }
    const sid = key ? subject : 'NULL', sidArgs = key ? [conversation, key] : [];
    // 値を省いた確定は、直近の提案の値を採用する。
    out.push(q(`INSERT INTO facts(conversation_id,job_id,seq,kind,text,value,confidence,needs_confirmation,subject_id,state,created,updated)
      SELECT ?,?,?,?,?,coalesce(?,(SELECT value FROM facts WHERE subject_id=${sid} AND status='active' AND state='proposed' ORDER BY id DESC LIMIT 1)),
        ?,?,${sid},?,?,?`,
      conversation, job, i, f.kind, f.text, f.value, ...sidArgs, f.confidence, f.needs_confirmation ? 1 : 0, ...sidArgs,
      f.op === 'propose' ? 'proposed' : 'confirmed', now, now),
    ...evidence('fact', 'facts', 'job_id=? AND seq=?', [job, i], f.evidence));
    if (key && f.op === 'confirm') out.push(
      q(`UPDATE facts SET state='superseded',superseded_by=(SELECT id FROM facts WHERE job_id=? AND seq=?),updated=?
        WHERE subject_id=${subject} AND status='active' AND state='confirmed' AND NOT (job_id=? AND seq=?)`,
        job, i, now, conversation, key, job, i),
      q(`UPDATE facts SET state='superseded',updated=? WHERE subject_id=${subject} AND status='active' AND state='proposed'`,
        now, conversation, key));
    if (key) out.push(q(`UPDATE fact_subjects SET updated=? WHERE conversation_id=? AND key=?`, now, conversation, key));
  });
  return out;
}

// 作成したタスクの key は t.key に記録する（後続の処理が参照する）。
function commitTasks({db, now}, {conversation}, job, v, refs, openTasks, lastKey) {
  const q = (sql, ...a) => db.prepare(sql).bind(...a);
  const evidence = evidenceOf(db, conversation, refs);
  const out = [];
  const seen = new Set(openTasks.map(t => norm(t.title) + '|' + t.assignee));
  const revision = (key, op, diff) => q(`INSERT INTO task_revisions(task_id,job_id,op,diff,created)
    SELECT id,?,?,?,? FROM tasks WHERE conversation_id=? AND key=?`, job, op, JSON.stringify(diff), now, conversation, key);
  let n = lastKey;
  for (const t of v.tasks) {
    if (t.op === 'create') {
      const sig = norm(t.title) + '|' + t.assignee;
      if (seen.has(sig)) continue;
      seen.add(sig);
      const key = t.key = 'T' + ++n;
      out.push(q(`INSERT INTO tasks(conversation_id,job_id,key,title,assignee,requester,due_date,due_text,due_certainty,
          commitment,confidence,needs_confirmation,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        conversation, job, key, t.title, t.assignee, t.requester, t.dueDate, t.dueText, t.certainty,
        t.commitment ? 1 : 0, t.confidence, t.needsConfirmation ? 1 : 0, now, now),
      revision(key, 'create', {title: t.title, assignee: t.assignee, requester: t.requester, due: t.dueDate ?? t.dueText}),
      ...evidence('task', 'tasks', 'conversation_id=? AND key=?', [conversation, key], t.evidence));
      continue;
    }
    // 確信の低い変更・完了・取消は反映せず、要確認として記録だけ残す。
    const diff = t.op === 'update' ? {title: t.title, assignee: t.assignee, requester: t.requester, due: t.dueDate ?? t.dueText,
      event: t.event === 'none' ? undefined : t.event} : {};
    if (t.needsConfirmation) out.push(
      q(`UPDATE tasks SET needs_confirmation=1,updated=? WHERE conversation_id=? AND key=? AND status='open'`, now, conversation, t.target),
      revision(t.target, t.op, {...diff, proposed: true}));
    else if (t.op === 'update') out.push(
      q(`UPDATE tasks SET title=coalesce(?,title),assignee=coalesce(?,assignee),requester=coalesce(?,requester),
          due_date=coalesce(?,due_date),due_text=coalesce(?,due_text),
          due_certainty=CASE WHEN ? IS NULL THEN due_certainty ELSE ? END,confidence=?,updated=?
          WHERE conversation_id=? AND key=? AND status='open'`,
        t.title, t.assignee, t.requester, t.dueDate, t.dueText, t.dueDate, t.certainty, t.confidence, now, conversation, t.target),
      revision(t.target, 'update', diff));
    else out.push(
      q(`UPDATE tasks SET status=?,confidence=?,updated=? WHERE conversation_id=? AND key=? AND status='open'`,
        t.op === 'complete' ? 'done' : 'cancelled', t.confidence, now, conversation, t.target),
      revision(t.target, t.op, {}));
    out.push(...evidence('task', 'tasks', 'conversation_id=? AND key=?', [conversation, t.target], t.evidence));
  }
  return out;
}

// 解析中に取消された発言を根拠にする結果は、確定と同時に無効化する。
function invalidateWithdrawn({db, now}, {conversation, gid}) {
  return analyzed.map(([type, table]) => db.prepare(`UPDATE ${table} SET status='invalidated',updated=?
    WHERE status!='invalidated' AND id IN (SELECT e.item_id FROM evidence e JOIN memory m ON m.gid=? AND m.mid=e.mid
    AND m.withdrawn=1 WHERE e.item_type=? AND e.conversation_id=?)`).bind(now, gid, type, conversation));
}
