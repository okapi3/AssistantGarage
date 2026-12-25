// 移行の検証用。v0.2 時点の架空データを入れた DB を作り、移行の前後で既存の行が変わらないことを比べる。
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

export const migrate = (sql, ...names) => { for (const n of names) sql.exec(readFileSync(`migrations/${n}.sql`, 'utf8')); };

export function legacyDb() {
  const sql = new DatabaseSync(':memory:');
  migrate(sql, '0001', '0002', '0003');
  sql.exec(`INSERT INTO room(id,gid,started) VALUES(1,'Cfake-legacy',1);
    INSERT INTO memory(gid,mid,sent,sender,body,withdrawn,job) VALUES('Cfake-legacy','1',2,'Ufake1','架空の既存発言',0,5);
    INSERT INTO conversations(id,channel,external_key,ai_enabled,created) VALUES(1,'line','Cfake-legacy',1,1);
    INSERT INTO participants(conversation_id,alias,id_hash,first_seen) VALUES(1,'P1','hash1',1);
    INSERT INTO analysis_jobs(id,conversation_id,status,created) VALUES(5,1,'done',3);
    INSERT INTO analysis_commits(job_id) VALUES(5);
    INSERT INTO tasks(conversation_id,job_id,key,title,assignee,requester,commitment,confidence,needs_confirmation,created,updated)
      VALUES(1,5,'T1','架空の作業','P2','P1',1,0.9,0,3,3),(1,5,'T2','架空の未了承','P2','P1',0,0.9,1,3,3);
    INSERT INTO task_revisions(task_id,job_id,op,diff,created) VALUES(1,5,'create','{}',3);
    INSERT INTO facts(conversation_id,job_id,seq,kind,text,value,confidence,created,updated)
      VALUES(1,5,0,'schedule','架空の日程','2027-01-08',0.9,3,3),(1,5,1,'decision','架空の決定',NULL,0.9,3,3);
    INSERT INTO balls(conversation_id,job_id,seq,holder,kind,about,confidence,created,updated) VALUES(1,5,0,'P2','work','架空',0.9,3,3);
    INSERT INTO summaries(conversation_id,job_id,seq,topic,situation,decided,unresolved,created,updated) VALUES(1,5,0,'架空','状況','[]','[]',3,3);
    INSERT INTO evidence(item_type,item_id,conversation_id,mid,sent) VALUES('task',1,1,'1',2),('fact',1,1,'1',2),('ball',1,1,'1',2),('summary',1,1,'1',2);
    INSERT INTO ai_usage(job_id,conversation_id,provider,model,cost_usd,status,created) VALUES(5,1,'openai','gpt-6-luna',0.0003,'ok',3);`);
  return sql;
}

const TABLES = ['room', 'memory', 'control', 'conversations', 'participants', 'principals', 'principal_conversations',
  'analysis_jobs', 'analysis_commits', 'summaries', 'tasks', 'task_revisions', 'facts', 'balls', 'evidence',
  'ai_usage', 'ai_budget', 'ai_settings', 'ai_prices'];
// added: 移行で増えた列（{table: [列名]}）。比較から外す。
export function snapshot(sql, added = {}) {
  return Object.fromEntries(TABLES.map(t => {
    const names = sql.prepare('SELECT name FROM pragma_table_info(?)').all(t).map(r => r.name).filter(n => !(added[t] ?? []).includes(n));
    return [t, sql.prepare(`SELECT ${names.join(',')} FROM ${t} ORDER BY rowid`).all().map(r => ({...r}))];
  }));
}
