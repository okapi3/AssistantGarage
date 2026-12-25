import {handleWebhook} from './channels/line/webhook.js';
import {purge} from './core/retention.js';
import {runAnalysis} from './core/scheduler.js';
export default {
  async fetch(req,env) {
    if(req.method!=='POST'||new URL(req.url).pathname!=='/line/webhook')
      return new Response(null,{status:404});
    return handleWebhook(req,env);
  },
  async scheduled(event,env) {
    const now=Date.now();
    // 解析結果の掃除は読み取り行数を抑えるため 1 時間に 1 回（毎時 15 分）だけ行う。
    const full=!event?.scheduledTime||new Date(event.scheduledTime).getUTCMinutes()===15;
    await purge(env.DB,now,full);
    await runAnalysis(env,now);
  }
};
