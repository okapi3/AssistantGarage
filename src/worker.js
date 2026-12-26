import {handleWebhook} from './channels/line/webhook.js';
import {purge} from './core/retention.js';
import {runAnalysis} from './core/scheduler.js';
import {handleAdmin} from './admin/handler.js';
import {purgeAuth} from './admin/session.js';
export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path === '/line/webhook') {
      if (req.method !== 'POST') return new Response(null, {status: 404});
      return handleWebhook(req, env);
    }
    if (path === '/admin' || path.startsWith('/admin/')) return handleAdmin(req, env);
    return new Response(null, {status: 404});
  },
  async scheduled(event, env) {
    const now = Date.now();
    // 解析結果の掃除は読み取り行数を抑えるため 1 時間に 1 回（毎時 15 分）だけ行う。
    const full = !event?.scheduledTime || new Date(event.scheduledTime).getUTCMinutes() === 15;
    await purge(env.DB, now, full);
    if (full) await purgeAuth(env.DB, now);
    await runAnalysis(env, now);
  }
};
