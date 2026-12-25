// 管理 API（/admin/api/*）。読み取り専用で GET だけを受ける。
// load(): 表示用の行データ（範囲の絞り込みは呼び出し側で済ませる）。identity: 認証済みの利用者（無ければ呼ばない）。
import {createModel} from './model.js';

export const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer'
};
const json = (body, status = 200) => new Response(JSON.stringify(body), {status,
  headers: {'content-type': 'application/json; charset=utf-8', ...SECURITY_HEADERS}});
const id = s => /^[1-9]\d{0,8}$/.test(s) ? Number(s) : null;

export async function handleApi(req, {load, now, demo}) {
  const url = new URL(req.url);
  if (req.method !== 'GET') return json({error: 'method_not_allowed'}, 405);
  const path = url.pathname.replace(/^\/admin\/api\//, '').split('/').filter(Boolean);
  let data;
  try { data = await load(); } catch { return json({error: 'unavailable'}, 503); }
  const m = createModel(data, now);
  const routes = {
    home: () => m.home(),
    tasks: () => path[1] ? m.task(id(path[1])) : m.tasks(url.searchParams.get('view') ?? 'mine'),
    requests: () => path[1] ? m.request(id(path[1])) : null,
    conversations: () => path[1] ? m.conversation(id(path[1])) : m.conversations(),
    confirm: () => m.confirm(),
    settings: () => m.settings()
  };
  if (!Object.hasOwn(routes, path[0] ?? '') || path.length > 2) return json({error: 'not_found'}, 404);
  const body = routes[path[0]]();
  if (!body) return json({error: 'not_found'}, 404);
  return json({demo: !!demo, ...body});
}
