// OpenAI Responses API。応答は保存させず（store: false）、Structured Outputs で形を固定する。
// エラー本文や会話内容はログにも戻り値にも含めず、エラーコードだけを返す。
const endpoint = 'https://api.openai.com/v1/responses';

export function openai(apiKey, fetchImpl = fetch) {
  return {name: 'openai', async analyze({model, system, input, schema, maxOutputTokens, effort, signal}) {
    const body = {
      model, store: false, max_output_tokens: maxOutputTokens, reasoning: {effort},
      // 会話本文は使い回さないため、キャッシュ書き込み（入力の 1.25 倍）はシステムプロンプトの末尾だけに限る。
      prompt_cache_options: {mode: 'explicit'},
      input: [
        {role: 'developer', content: [{type: 'input_text', text: system, prompt_cache_breakpoint: {mode: 'explicit'}}]},
        {role: 'user', content: [{type: 'input_text', text: JSON.stringify(input)}]}
      ],
      text: {format: {type: 'json_schema', name: 'conversation_analysis', strict: true, schema}}
    };
    let res;
    try {
      res = await fetchImpl(endpoint, {method: 'POST', signal, body: JSON.stringify(body),
        headers: {authorization: `Bearer ${apiKey}`, 'content-type': 'application/json'}});
    } catch (err) {
      return {status: 'error', retryable: true, usage: null, errorCode: err?.name === 'AbortError' ? 'timeout' : 'network'};
    }
    let json = null;
    try { json = await res.json(); } catch {}
    if (!res.ok) {
      const code = typeof json?.error?.code === 'string' ? json.error.code.slice(0, 40) : null;
      const retryable = (res.status === 429 && code !== 'insufficient_quota') || res.status === 408 || res.status >= 500;
      // HTTP エラーの応答は生成が行われていないため、使用量 0 として扱う。
      return {status: 'error', retryable, usage: zero(), errorCode: `http_${res.status}${code ? ':' + code : ''}`};
    }
    const usage = readUsage(json?.usage);
    const message = Array.isArray(json?.output) ? json.output.find(o => o?.type === 'message') : null;
    const parts = Array.isArray(message?.content) ? message.content : [];
    if (parts.some(p => p?.type === 'refusal')) return {status: 'refusal', retryable: false, usage, errorCode: 'refusal', model: json.model};
    if (json?.status === 'incomplete') return {status: 'incomplete', retryable: false, usage, model: json.model,
      errorCode: `incomplete:${String(json.incomplete_details?.reason ?? 'unknown').slice(0, 30)}`};
    const out = parts.find(p => p?.type === 'output_text')?.text;
    try {
      return {status: 'ok', data: JSON.parse(out), usage, model: json.model, retryable: false};
    } catch {
      return {status: 'error', retryable: false, usage, errorCode: 'invalid_json', model: json?.model};
    }
  }};
}

const zero = () => ({input: 0, cachedInput: 0, cacheWrite: 0, output: 0, reasoning: 0});
const int = v => Number.isSafeInteger(v) && v > 0 ? v : 0;
function readUsage(u) {
  if (!u) return null;
  return {input: int(u.input_tokens), cachedInput: int(u.input_tokens_details?.cached_tokens),
    cacheWrite: int(u.input_tokens_details?.cache_write_tokens), output: int(u.output_tokens),
    reasoning: int(u.output_tokens_details?.reasoning_tokens)};
}
