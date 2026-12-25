// 料金は ai_prices（USD / 100 万トークン）から引く。コードに価格を持たない。
// 予算は呼び出し前に「想定最大料金」を予約し、呼び出し後に実額で精算する。
// D1 は 1 つの DB への書き込みを順に処理するため、条件付き UPDATE の予約は同時実行でも上限を超えない。
const M = 1e6;
const jstDay = now => new Date(now + 9 * 3600000).toISOString().slice(0, 10);
export const periods = now => { const d = jstDay(now); return ['M' + d.slice(0, 7), 'D' + d]; };

export function price(db, provider, model, now) {
  return db.prepare(`SELECT input,cached_input,cache_write,output FROM ai_prices
    WHERE provider=? AND model=? AND effective_from<=? ORDER BY effective_from DESC LIMIT 1`)
    .bind(provider, model, now).first();
}

export async function settings(db) {
  const {results} = await db.prepare('SELECT key,value FROM ai_settings').all();
  const s = Object.fromEntries(results.map(r => [r.key, r.value]));
  return {enabled: s.enabled === '1', monthly: Number(s.monthly_limit_usd) || 0, daily: Number(s.daily_limit_usd) || 0};
}

// 日本語は 1 文字 1 トークン前後のため、文字数の 1.2 倍で多めに見積もる。
export const estimateTokens = chars => Math.ceil(chars * 1.2);
export const estimateCost = (p, inputTokens, maxOutput) =>
  (inputTokens * Math.max(p.input, p.cache_write) + maxOutput * p.output) / M;
export function cost(p, u) {
  const plain = Math.max(0, u.input - u.cachedInput - u.cacheWrite);
  return (plain * p.input + u.cachedInput * p.cached_input + u.cacheWrite * p.cache_write + u.output * p.output) / M;
}

const limitsFor = (now, s) => periods(now).map((period, i) => [period, i ? s.daily : s.monthly]);
const ensure = (db, now, s) => db.batch(limitsFor(now, s).map(([period, limit]) =>
  db.prepare(`INSERT INTO ai_budget(period,limit_usd) VALUES(?,?)
    ON CONFLICT(period) DO UPDATE SET limit_usd=excluded.limit_usd`).bind(period, limit)));

export async function remaining(db, now, s) {
  await ensure(db, now, s);
  const [m, d] = periods(now);
  const {results} = await db.prepare(`SELECT limit_usd-spent_usd-reserved_usd AS left FROM ai_budget WHERE period IN (?,?)`)
    .bind(m, d).all();
  return Math.min(...results.map(r => r.left));
}

// 予約できたら精算に使う期間を返す。月・日のどちらかが上限を超えるなら null。
export async function reserve(db, now, amount, s) {
  await ensure(db, now, s);
  const taken = [];
  for (const period of periods(now)) {
    const r = await db.prepare(`UPDATE ai_budget SET reserved_usd=reserved_usd+?
      WHERE period=? AND spent_usd+reserved_usd+?<=limit_usd`).bind(amount, period, amount).run();
    if (r.meta.changes !== 1) {
      if (taken.length) await db.batch(settle(db, taken, amount, 0));
      return null;
    }
    taken.push(period);
  }
  return taken;
}

export const settle = (db, taken, reserved, actual) => taken.map(period => db.prepare(
  `UPDATE ai_budget SET reserved_usd=max(0,reserved_usd-?),spent_usd=spent_usd+? WHERE period=?`)
  .bind(reserved, actual, period));
