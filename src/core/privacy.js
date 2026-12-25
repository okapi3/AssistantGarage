// 外部 AI へ送る前の個人情報マスキングと、チャネル ID の仮名化。
// 順序に意味がある: URL の中のメールや数字、カード番号の中の 12 桁などを先に丸ごと置き換える。
const rules = [
  ['URL', /https?:\/\/[^\s<>"']+/g],
  ['EMAIL', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g],
  ['CARD', /(?<!\d)(?:\d[ -]?){12,15}\d(?!\d)/g],
  ['ID_NUMBER', /(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/g],
  ['PHONE', /(?<![\d-])(?:\+81[ -]?\(?0?\d{1,4}\)?|0\d{1,4}|\(0\d{1,4}\))[ -]?\d{1,4}[ -]?\d{3,4}(?![\d-])/g],
  ['POSTAL', /〒\s?\d{3}-?\d{4}(?!\d)|(?<![\d-])\d{3}-\d{4}(?![\d-])/g],
  ['ACCOUNT', /(?<=口座(?:番号)?\s*[:：]?\s*(?:普通|当座)?\s*)\d{6,8}(?!\d)/g]
];

// 同じ値には同じ置換記号を返す（1 回の送信の中だけで有効）。
export function createMasker() {
  const seen = new Map(), count = {};
  return text => {
    let s = String(text ?? '').normalize('NFKC');
    for (const [label, re] of rules) s = s.replace(re, v => {
      const k = label + '\u0000' + v.replace(/[\s()-]/g, '');
      if (!seen.has(k)) seen.set(k, `[${label}_${count[label] = (count[label] || 0) + 1}]`);
      return seen.get(k);
    });
    return s;
  };
}

export async function hashId(secret, channel, id) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(channel + ':' + id));
  return [...new Uint8Array(sig).slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}
