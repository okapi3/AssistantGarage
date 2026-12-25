// デザイン確認用のプレビュー Worker。架空データだけを返し、実データ（D1）には一切つながない。
// `npm run dashboard:preview`（wrangler versions upload）で本番に配信しない版として上げ、Version URL で開く。
import {handleApi} from './api.js';
import {demoData} from './demo.js';

const JST = 9 * 3600e3;
// デモの「今日」の出来事は 09:30 までなので、それより前に開いたときは 09:45（JST）として見せる。
export function demoNow(real) {
  const morning = Math.floor((real + JST) / 86400e3) * 86400e3 - JST + (9 * 60 + 45) * 60e3;
  return Math.max(real, morning);
}

export default {
  async fetch(req, env) {
    if (env.DB) return new Response('misconfigured', {status: 500});
    const url = new URL(req.url);
    if (url.pathname === '/' || url.pathname === '/admin') return Response.redirect(new URL('/admin/', url), 302);
    if (url.pathname.startsWith('/admin/api/')) {
      const now = demoNow(Date.now());
      return handleApi(req, {load: () => demoData(now), now, demo: true});
    }
    if (url.pathname.startsWith('/admin/') && (req.method === 'GET' || req.method === 'HEAD')) return env.ASSETS.fetch(req);
    return new Response(null, {status: 404});
  }
};
