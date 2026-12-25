import {openai} from './openai.js';
// 業務ロジックが使うのは analyze() だけ。
// analyze({model, system, input, schema, maxOutputTokens, effort, signal}) は次を返す:
// {status: 'ok'|'refusal'|'incomplete'|'error', data, model, retryable, errorCode,
//  usage: {input, cachedInput, cacheWrite, output, reasoning} | null（課金量が不明なとき）}
export function createProvider(env, fetchImpl = fetch) {
  if ((env.AI_PROVIDER || 'openai') === 'openai' && env.OPENAI_API_KEY) return openai(env.OPENAI_API_KEY, fetchImpl);
  return null;
}
