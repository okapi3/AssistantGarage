const {getPlatformProxy}=require('wrangler');
const {createHmac}=require('node:crypto');
const assert=require('node:assert/strict');
(async()=>{
 const mf=await getPlatformProxy({persist:false}); const worker=(await import('./dist/worker.js')).default;
 try {
 const db=mf.env.DB;
 const fs=require('node:fs');
 for(const f of fs.readdirSync('migrations').filter(f=>f.endsWith('.sql')).sort())
  for(const s of fs.readFileSync('migrations/'+f,'utf8').split(';')) if(s.trim()) await db.prepare(s).run();
 const t=Date.now()-500;
 const event=(id,text,userId)=>({type:'message',mode:'active',source:{type:'group',groupId:'fake',userId},timestamp:t+id,message:{id:String(id),type:'text',text}});
 async function post(events){
  const body=JSON.stringify({events});
  const res=await worker.fetch(new Request('https://local.test/line/webhook',{method:'POST',body,headers:{'x-line-signature':createHmac('sha256','dummy').update(body).digest('base64')}}),{DB:db,LINE_CHANNEL_SECRET:'dummy',PAIR_CODE:'a'.repeat(32),ADMIN_USER_IDS:'admin'});
  assert.equal(res.status,200);
 }
 await post([event(1,'/asista '+'a'.repeat(32)),event(2,'test')]);
 const read=()=>db.prepare('SELECT body FROM memory').first();
 assert.equal((await read()).body,'test');
 await post([{...event(3,''),type:'unsend',unsend:{messageId:'2'}}]);
 assert.equal((await read()).body,null);
 await post([event(4,'live'),event(6,'paused')]);
 await post([event(5,'/asista stop','member'),event(7,'/asista start','member'),event(8,'ignored')]);
 await post([event(9,'/asista start','admin'),event(10,'resumed')]);
 const {results}=await db.prepare('SELECT body FROM memory WHERE withdrawn=0 ORDER BY sent').all();
 assert.deepEqual(results.map(r=>r.body),['live','resumed']);
 console.log('Worker + D1 OK');
 }finally{await mf.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});
