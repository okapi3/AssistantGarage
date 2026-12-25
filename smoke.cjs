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
 const env={DB:db,LINE_CHANNEL_SECRET:'dummy',PAIR_CODE:'a'.repeat(32),ADMIN_USER_IDS:'admin',ID_HASH_KEY:'smoke-hash-key',AI_ENABLED:'true'};
 async function post(events){
  const body=JSON.stringify({events});
  const res=await worker.fetch(new Request('https://local.test/line/webhook',{method:'POST',body,headers:{'x-line-signature':createHmac('sha256','dummy').update(body).digest('base64')}}),env);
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

 // AI 解析の SQL を D1 エンジンで通す（外部 API は呼ばず、架空の応答を返すモックを使う）。
 const {runAnalysis}=await import('./src/core/scheduler.js');
 const {purge}=await import('./src/core/retention.js');
 assert.equal((await db.prepare('SELECT DISTINCT job FROM memory').all()).results.length,1);
 await post([event(11,'/asista ai on','member'),event(12,'/asista ai on','admin'),event(13,'見積もりを作ります','member')]);
 await db.prepare(`UPDATE ai_settings SET value='1' WHERE key='enabled'`).run();
 const calls=[];
 const ev=['m1'];
 const provider={name:'openai',analyze:async req=>{calls.push(req);return {status:'ok',model:'gpt-6-luna',
  usage:{input:3000,cachedInput:0,cacheWrite:0,output:500,reasoning:100},
  data:{summary:{topic:'見積もり',situation:'作成予定',decided:[],unresolved:[],evidence:ev},
   balls:[{holder:'P1',kind:'work',about:'見積もり作成',confidence:0.9,evidence:ev}],
   task_ops:[{op:'create',target:null,title:'見積もり作成',assignee:'P1',requester:null,due:{text:null,date:null,certainty:'unknown'},
    commitment:true,confidence:0.9,needs_confirmation:false,evidence:ev}],
   facts:[{kind:'decision',text:'見積もりを作る',value:null,confidence:0.9,needs_confirmation:false,evidence:ev}],
   ignored:[],suspicious_instructions:[]}};}};
 const r=await runAnalysis(env,Date.now()+10*60000,{provider});
 assert.deepEqual(r.jobs.map(j=>j.status),['done']);
 assert.deepEqual(calls[0].input.new_messages.map(m=>m.text),['見積もりを作ります']);
 const count=async t=>(await db.prepare(`SELECT count(*) n FROM ${t}`).first()).n;
 for(const [t,n] of [['tasks',1],['facts',1],['balls',1],['summaries',1],['evidence',4],['ai_usage',1],['analysis_commits',1],['participants',1]])
  assert.equal(await count(t),n,t);
 await post([{...event(14,''),type:'unsend',unsend:{messageId:'13'}}]);
 assert.equal((await db.prepare('SELECT status FROM tasks').first()).status,'invalidated');
 await purge(db,Date.now(),true);
 console.log('AI 解析 + D1 OK');
 }finally{await mf.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});
