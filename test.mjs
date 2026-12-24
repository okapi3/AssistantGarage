import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './local.mjs';
import worker from './src/worker.js';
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
for(const type of ['leave','stop']) test(type+'で停止し再登録不可',async()=>{
 const {start,msg,send,rows}=fixture();
 await send([start,msg(2,'before'),type==='leave'?{...msg(3,''),type}:msg(3,'/asista stop'),start,msg(4,'after')]);
 assert.deepEqual(rows().map(r=>r.body),['before']);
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
