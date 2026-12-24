import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import worker from './src/worker.js';
export function fixture(){
 const sql=new DatabaseSync(':memory:');
 for(const f of readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort())
   sql.exec(readFileSync('migrations/'+f,'utf8'));
 const DB={
   prepare:s=>({bind:(...p)=>({run:()=>sql.prepare(s).run(...p)})}),
   batch:items=>{sql.exec('BEGIN');try{items.forEach(x=>x.run());sql.exec('COMMIT')}
     catch(err){sql.exec('ROLLBACK');throw err}}
 };
 const env={DB,LINE_CHANNEL_SECRET:'dummy',PAIR_CODE:'a'.repeat(32),ADMIN_USER_IDS:'admin, admin2'};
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
