import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import worker from './src/worker.js';
// D1 の prepare/bind/run/all/first/batch を Node 内蔵 SQLite で再現する（batch はトランザクション）。
export function d1(sql){
 const exec=(s,p)=>{const st=sql.prepare(s);
   if(/^\s*(SELECT|WITH)\b|\bRETURNING\b/i.test(s)) return {results:st.all(...p),success:true,meta:{changes:0}};
   const r=st.run(...p);
   return {results:[],success:true,meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};};
 const stmt=(s,p=[])=>({bind:(...q)=>stmt(s,q),run:async()=>exec(s,p),all:async()=>exec(s,p),
   first:async c=>{const r=exec(s,p).results[0];return r===undefined?null:c?r[c]:r},sync:()=>exec(s,p)});
 return {prepare:s=>stmt(s),
   batch:async items=>{sql.exec('BEGIN');try{const out=items.map(x=>x.sync());sql.exec('COMMIT');return out}
     catch(err){sql.exec('ROLLBACK');throw err}}};
}
export function fixture(){
 const sql=new DatabaseSync(':memory:');
 for(const f of readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort())
   sql.exec(readFileSync('migrations/'+f,'utf8'));
 const DB=d1(sql);
 const env={DB,LINE_CHANNEL_SECRET:'dummy',PAIR_CODE:'a'.repeat(32),ADMIN_USER_IDS:'admin, admin2',ID_HASH_KEY:'test-hash-key'};
 const t=Date.now()-10000;
 const msg=(i,text,groupId='test',userId='client')=>({type:'message',mode:'active',
    source:{type:'group',groupId,userId},message:{type:'text',id:String(i),text},timestamp:t+i});
 const start=msg(1,'/asista '+env.PAIR_CODE);
 const send=async(events,key='dummy')=>{
   const body=JSON.stringify({events});
   const signature=createHmac('sha256',key).update(body).digest('base64');
   return (await worker.fetch(new Request('https://local.test/line/webhook',{
      method:'POST',body,headers:{'x-line-signature':signature}}),env)).status;
 };
 const rows=()=>sql.prepare('SELECT * FROM memory ORDER BY sent').all();
 return {env,sql,msg,start,send,rows};
}
