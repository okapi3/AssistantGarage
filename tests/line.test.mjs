import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../local.mjs';
import worker from '../src/worker.js';
import {readdirSync,readFileSync} from 'node:fs';
import {fixClock} from './helpers.mjs';
fixClock();
test('署名・接続確認・公開読み取り不可',async()=>{
 const {send,start,env}=fixture();
 assert.equal(await send([start],'bad'),401);
 assert.equal(await send([]),200);
 assert.equal((await worker.fetch(new Request('https://local.test/line/webhook'),env)).status,404);
});
test('明示開始・一室限定・個人と画像は除外',async()=>{
 const {start,msg,send,rows}=fixture();
 assert.equal(await send([msg(0,'開始前'),msg(1,'/asista bad'),msg(2,'対象外')]),200);
 assert.equal(rows().length,0);
 assert.equal(await send([start,msg(2,start.message.text,'b'),msg(3,'別','b'),
 {...msg(4,'DM'),source:{type:'user'}},{...msg(5,'画像'),message:{type:'image'}},msg(6,'対象')]),200);
 assert.deepEqual(rows().map(r=>r.body),['対象']);
});
test('再配信・取消・逆順到着',async()=>{
 const {start,msg,send,rows}=fixture();
 const undo=id=>({...msg(6,''),type:'unsend',unsend:{messageId:String(id)}});
 const m=msg(2,'本文');
 await send([start,m,m]);assert.equal(rows().length,1);
 assert.equal(await send([undo(2),m,undo(3),msg(3,'遅延')]),200);
 assert.deepEqual(rows().map(r=>[r.body,r.sender]),[[null,null],[null,null]]);
});
test('退出で恒久停止し再登録・再開不可',async()=>{
 const {start,msg,send,rows}=fixture();
 await send([start,msg(2,'before'),{...msg(3,''),type:'leave'},start,
   msg(4,'/asista start','test','admin'),msg(5,'after')]);
 assert.deepEqual(rows().map(r=>r.body),['before']);
});
test('停止と再開を繰り返せる・制御コマンドは保存しない',async()=>{
 const {start,msg,send,rows,sql}=fixture();
 const resume=i=>msg(i,'/asista start','test','admin');
 assert.equal(await send([start,msg(2,'a'),msg(3,'/asista stop'),msg(4,'b'),resume(5),msg(6,'c'),
   msg(7,'/asista stop','test','admin'),msg(8,'d'),msg(9,'/asista start','test','admin2'),msg(10,'e')]),200);
 assert.deepEqual(rows().map(r=>r.body),['a','c','e']);
 assert.equal(sql.prepare('SELECT count(*) n FROM control').get().n,4);
});
test('再開は管理者のみ',async()=>{
 const {start,msg,send,rows,env}=fixture();
 const noUser={...msg(4,'/asista start'),source:{type:'group',groupId:'test'}};
 await send([start,msg(2,'/asista stop'),msg(3,'/asista start'),noUser,
   msg(5,'/asista start','test','admin '),msg(6,'x')]);
 assert.deepEqual(rows(),[]);
 env.ADMIN_USER_IDS=undefined;
 await send([msg(7,'/asista start','test','admin'),msg(8,'y')]);
 assert.deepEqual(rows(),[]);
 env.ADMIN_USER_IDS='admin';
 await send([msg(9,'/asista start','test','admin'),msg(10,'z')]);
 assert.deepEqual(rows().map(r=>r.body),['z']);
});
test('制御の再配信は一度だけ反映',async()=>{
 const {start,msg,send,rows,sql}=fixture();
 const s=msg(2,'/asista stop'),r=msg(4,'/asista start','test','admin');
 await send([start,s,s,msg(3,'a'),r,r,msg(5,'b'),s]);
 assert.deepEqual(rows().map(r=>r.body),['b']);
 assert.equal(sql.prepare('SELECT count(*) n FROM control').get().n,2);
});
test('順序逆転: 遅れた停止は停止期間の発言を消し、時刻で判定する',async()=>{
 const {start,msg,send,rows}=fixture();
 await send([start,msg(2,'before'),msg(4,'during'),msg(7,'after')]);
 await send([msg(6,'/asista start','test','admin'),msg(3,'/asista stop')]);
 await send([msg(5,'late-during'),msg(8,'late-after')]);
 assert.deepEqual(rows().map(r=>r.body),['before','after','late-after']);
});
test('同時刻の停止と再開は停止を優先',async()=>{
 const {start,msg,send,rows}=fixture();
 const r={...msg(3,'/asista start','test','admin'),message:{type:'text',id:'r',text:'/asista start'}};
 await send([start,r,msg(3,'/asista stop'),msg(4,'x')]);
 assert.deepEqual(rows(),[]);
});
test('停止中も送信取消を反映',async()=>{
 const {start,msg,send,rows}=fixture();
 const undo=(i,id)=>({...msg(i,''),type:'unsend',unsend:{messageId:String(id)}});
 await send([start,msg(2,'a'),msg(3,'/asista stop'),undo(4,2),undo(5,9)]);
 assert.deepEqual(rows().map(r=>[r.body,r.sender,r.withdrawn]),[[null,null,1],[null,null,1]]);
 await send([msg(9,'late')]);
 assert.equal(rows()[1].body,null);
});
test('期限前の制御は最新1件だけ残し、長期停止を維持',async()=>{
 const {start,msg,send,rows,env,sql}=fixture();
 await send([start,msg(2,'/asista stop'),msg(3,'/asista start','test','admin'),msg(4,'/asista stop')]);
 sql.exec("UPDATE control SET at=at-8*86400000");
 await worker.scheduled({},env);
 assert.deepEqual(sql.prepare('SELECT action FROM control').all().map(r=>r.action),['stop']);
 await send([msg(5,'x')]);
 assert.deepEqual(rows(),[]);
});
test('7日経過後の削除',async()=>{
 const {start,msg,send,rows,env,sql}=fixture();
 await send([start,msg(2,'old'),msg(3,'new')]);sql.exec("UPDATE memory SET sent=0 WHERE mid='2'");
 await worker.scheduled({},env); assert.deepEqual(rows().map(r=>r.body),['new']);
});
test('不正な形のイベントは無視',async()=>{
 const {start,msg,send,rows}=fixture();
 assert.equal(await send([null,1,'x',start,msg(2,'対象')]),200);
 assert.deepEqual(rows().map(r=>r.body),['対象']);
});
test('DBエラーは成功扱いにしない',async()=>{
 const {env,start,send}=fixture();env.DB.batch=()=>{throw Error()};assert.equal(await send([start]),503);
});
test('新しい会話は AI 無効で始まり、全体スイッチが有効でも管理者の /asista ai on までは解析対象外。他のグループは保存しない',async()=>{
 const {start,msg,send,rows,sql,env}=fixture();
 env.AI_ENABLED='true';
 sql.exec(`UPDATE ai_settings SET value='1' WHERE key='enabled'`);
 assert.equal(await send([start,msg(2,'有効化前'),msg(3,'/asista ai on'),msg(4,'一般の参加者の on の後'),
   msg(5,'/asista ai on','other','admin'),msg(6,'他のグループ','other')]),200);
 assert.deepEqual(sql.prepare('SELECT external_key,ai_enabled FROM conversations').all().map(r=>[r.external_key,r.ai_enabled]),[['test',0]]);
 assert.deepEqual(rows().map(r=>[r.body,r.job]),[['有効化前',0],['一般の参加者の on の後',0]]);
 assert.equal(await send([msg(7,'/asista ai on','test','admin'),msg(8,'有効化後')]),200);
 assert.equal(sql.prepare('SELECT ai_enabled FROM conversations').get().ai_enabled,1);
 assert.deepEqual(rows().map(r=>[r.body,r.job]),[['有効化前',0],['一般の参加者の on の後',0],['有効化後',null]]);
});
test('外部への送信先は OpenAI の API だけ（LINE への返信・通知のコードを持たない）',()=>{
 const files=readdirSync('src',{recursive:true}).filter(f=>f.endsWith('.js'));
 const urls=files.flatMap(f=>readFileSync('src/'+f,'utf8').match(/https?:\/\/[^\s'"`)]+/g)??[]);
 assert.deepEqual([...new Set(urls)].sort(),['https://access.line.me','https://access.line.me/oauth2/v2.1/authorize',
   'https://api.line.me/oauth2/v2.1/token','https://api.line.me/oauth2/v2.1/verify','https://api.openai.com/v1/responses']);
 for(const f of files) assert.doesNotMatch(readFileSync('src/'+f,'utf8'),/api-data\.line\.me|replyToken|\/message\/push|\/message\/reply/,f);
});
