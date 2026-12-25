// 実 API 検証専用の Worker。`wrangler versions upload` で本番に配信しない版として上げ、Version URL からだけ呼ぶ。
// D1 は束縛しない（実データに触れない）。モデル・プロンプト・スキーマ・出力上限はここで固定し、呼び出し側は入力だけを渡す。
// 利用期限とトークンは eval/.local/token.js（Git 管理外）から埋め込む。
import {openai} from '../src/ai/openai.js';
import {SCHEMA, SYSTEM_PROMPT} from '../src/core/prompt.js';
import {EXPIRES, TOKEN} from './.local/token.js';

const MODEL = 'gpt-6-luna';
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});

export default {
  async fetch(req, env) {
    if (req.method !== 'POST' || new URL(req.url).pathname !== '/eval') return new Response(null, {status: 404});
    if (Date.now() > EXPIRES) return new Response(null, {status: 410});
    if (req.headers.get('authorization') !== `Bearer ${TOKEN}`) return new Response(null, {status: 401});
    if (env.DB || !env.OPENAI_API_KEY) return json({status: 'error', errorCode: 'misconfigured'}, 500);
    const text = await req.text();
    if (text.length > 40000) return new Response(null, {status: 413});
    let input;
    try { ({input} = JSON.parse(text)); } catch { return new Response(null, {status: 400}); }
    if (!input || typeof input !== 'object' || !Array.isArray(input.new_messages)) return new Response(null, {status: 400});
    const started = Date.now();
    const r = await openai(env.OPENAI_API_KEY).analyze({model: MODEL, system: SYSTEM_PROMPT, input, schema: SCHEMA,
      maxOutputTokens: 2000, effort: 'low', signal: AbortSignal.timeout(60000)});
    return json({...r, ms: Date.now() - started});
  }
};
