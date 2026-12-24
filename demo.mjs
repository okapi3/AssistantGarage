import {fixture} from './local.mjs';
const {start,msg,send,rows}=fixture();
const action=msg(3,'金曜日までに修正します！','test','okapi');
await send([msg(0,'開始前'),start,msg(2,'フォームの修正をお願いできますか？'),action,action,msg(4,'別グループ','other')]);
console.log('Asista  /  テスト案件  /  架空のLINE会話');
for(const r of rows()) console.log(r.sender==='okapi'?'おかぴ':'先方',r.body);
if(rows().length!==2) throw Error('demo failed');
