// 実データの読み込み。呼び出し側が渡した会話 ID だけを読み、LINE の ID・グループ ID・メッセージ ID は返さない。
import {hashId} from '../core/privacy.js';
import {conversationAlias} from './scope.js';

const DAY = 86400000;
const placeholders = ids => ids.map(() => '?').join(',');

export async function loadDashboard(db, env, user, conversationIds, now) {
  const empty = emptyData(user);
  if (!conversationIds.length) return empty;
  const inn = placeholders(conversationIds);
  const q = async (sql, ...p) => (await db.prepare(sql).bind(...p).all()).results;

  const convs = await q(`SELECT c.id, c.external_key AS gid, c.ai_enabled AS ai, c.created,
      r.stopped FROM conversations c LEFT JOIN room r ON r.gid=c.external_key
    WHERE c.id IN (${inn})`, ...conversationIds);
  const groups = [];
  const people = {};
  const aliases = {};
  for (const [i, c] of convs.entries()) {
    const saving = await savingOf(db, c.gid, c.stopped);
    const last = await db.prepare(`SELECT finished, status, error_code FROM analysis_jobs
      WHERE conversation_id=? AND status IN ('done','failed') ORDER BY id DESC LIMIT 1`).bind(c.id).first();
    const pending = await db.prepare(`SELECT count(*) AS n FROM memory WHERE gid=? AND job IS NULL AND withdrawn=0`).bind(c.gid).first();
    groups.push({
      id: c.id, name: convs.length === 1 ? 'テストグループ' : `グループ ${i + 1}`,
      saving, ai: c.ai ? 'on' : 'off',
      lastAnalyzed: last?.finished ?? null, pending: pending?.n ?? 0,
      error: last?.status === 'failed' && last.error_code ? {code: last.error_code, at: last.finished ?? now, retried: true} : null
    });
    aliases[c.id] = await conversationAlias(db, env, c.id, user);
    people[c.id] = await peopleOf(db, env, c, user);
  }

  const tasks = await q(`SELECT id, conversation_id, key, title, assignee, requester, due_date, due_text, due_certainty,
      status, stage, needs_confirmation, confidence, commitment, strength, trigger_text, created, updated
    FROM tasks WHERE conversation_id IN (${inn}) AND status!='invalidated'`, ...conversationIds);
  const requests = await q(`SELECT id, conversation_id, key, title, requester, addressee, kind, status, confidence,
      needs_confirmation, created, updated FROM requests WHERE conversation_id IN (${inn}) AND status!='invalidated'`, ...conversationIds);
  const balls = await q(`SELECT id, conversation_id, holder, kind, about, origin, status, confidence, created
    FROM balls WHERE conversation_id IN (${inn}) AND status='active'`, ...conversationIds);
  const facts = await q(`SELECT f.id, f.conversation_id, f.kind, f.text, f.value, f.state, f.confidence, f.needs_confirmation,
      f.created, s.label, f.subject_id FROM facts f LEFT JOIN fact_subjects s ON s.id=f.subject_id
    WHERE f.conversation_id IN (${inn}) AND f.status!='invalidated'`, ...conversationIds);
  // 置き換え関係: 同じ対象で superseded の直前版
  for (const f of facts) {
    if (f.subject_id && f.state === 'confirmed') {
      const prev = await db.prepare(`SELECT id FROM facts WHERE subject_id=? AND state='superseded' AND superseded_by=?`)
        .bind(f.subject_id, f.id).first();
      if (prev) f.replaces = prev.id;
    }
  }
  const summaries = (await q(`SELECT conversation_id, topic, situation, decided, unresolved, created
    FROM summaries WHERE conversation_id IN (${inn}) AND status='active'`, ...conversationIds))
    .map(s => ({...s, decided: parseList(s.decided), unresolved: parseList(s.unresolved)}));
  const evidenceRows = await q(`SELECT item_type, item_id, conversation_id, mid FROM evidence WHERE conversation_id IN (${inn})`, ...conversationIds);
  const revisions = await q(`SELECT r.task_id, r.op, r.diff, r.created FROM task_revisions r
    JOIN tasks t ON t.id=r.task_id WHERE t.conversation_id IN (${inn})`, ...conversationIds);
  const usage = await q(`SELECT conversation_id, created, input_tokens, cached_tokens, output_tokens, cost_usd, status
    FROM ai_usage WHERE conversation_id IN (${inn})`, ...conversationIds);

  const messages = [];
  for (const c of convs) {
    const rows = await q(`SELECT mid, sender, body, sent, withdrawn FROM memory WHERE gid=? AND sent>?`, c.gid, now - 7 * DAY);
    const aliasBySender = await senderAliases(db, env, c.id, rows);
    for (const m of rows) messages.push({
      mid: m.mid, conversation_id: c.id, sender: m.sender ? (aliasBySender.get(m.sender) ?? null) : null,
      body: m.withdrawn ? null : m.body, sent: m.sent, withdrawn: m.withdrawn
    });
  }

  const budget = {
    monthly: Number((await db.prepare(`SELECT value FROM ai_settings WHERE key='monthly_limit_usd'`).first())?.value ?? 3),
    daily: Number((await db.prepare(`SELECT value FROM ai_settings WHERE key='daily_limit_usd'`).first())?.value ?? 0.2)
  };
  const aiGlobal = (await db.prepare(`SELECT value FROM ai_settings WHERE key='enabled'`).first())?.value === '1';

  return {
    demo: false, auth: 'LINE ログイン',
    me: {name: user.name || 'あなた', alias: aliases[conversationIds[0]] ?? null, aliases},
    groups, people, tasks, requests, balls, facts, summaries, messages,
    evidence: evidenceRows, taskRevisions: revisions, usage, budget, aiGlobal, retentionDays: 7
  };
}

function emptyData(user) {
  return {demo: false, auth: 'LINE ログイン', me: {name: user.name || 'あなた', alias: null, aliases: {}},
    groups: [], people: {}, tasks: [], requests: [], balls: [], facts: [], summaries: [], messages: [],
    evidence: [], taskRevisions: [], usage: [], budget: {monthly: 3, daily: 0.2}, aiGlobal: false, retentionDays: 7};
}

async function savingOf(db, gid, stopped) {
  if (stopped) return 'stopped';
  const last = await db.prepare('SELECT action FROM control WHERE gid=? ORDER BY at DESC, action=\'stop\' DESC LIMIT 1').bind(gid).first();
  return last?.action === 'stop' ? 'stopped' : 'on';
}

async function peopleOf(db, env, conv, user) {
  const map = {};
  const {results} = await db.prepare('SELECT alias FROM participants WHERE conversation_id=?').bind(conv.id).all();
  for (const r of results) map[r.alias] = r.alias;
  const mine = await conversationAlias(db, env, conv.id, user);
  if (mine) map[mine] = user.name || 'あなた';
  return map;
}

async function senderAliases(db, env, conversationId, rows) {
  const map = new Map();
  const {results} = await db.prepare('SELECT alias, id_hash FROM participants WHERE conversation_id=?').bind(conversationId).all();
  const byHash = new Map(results.map(r => [r.id_hash, r.alias]));
  for (const sender of new Set(rows.map(r => r.sender).filter(Boolean))) {
    const h = await hashId(env.ID_HASH_KEY, 'line', sender);
    if (byHash.has(h)) map.set(sender, byHash.get(h));
  }
  return map;
}

const parseList = v => { try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
