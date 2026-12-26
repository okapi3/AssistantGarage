// アシさん｜Asista 管理ダッシュボード（閲覧専用）。表示用データは /admin/api/* から受け取り、文字列はすべて textContent で入れる。
const app = document.getElementById('app');

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const svg = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
const back = (href, label = '戻る') => h('a', {class: 'back', href}, svg('M14.5 6 8.5 12l6 6'), label);
const yen = usd => `$${usd.toFixed(usd < 0.1 ? 4 : 2)}`;
const num = n => n.toLocaleString('ja-JP');

// 架空データの場面（?scene=morning|night|done）はプレビューでだけ意味を持つ。
const scene = new URLSearchParams(location.search).get('scene');
async function api(path) {
  const url = `api/${path}${scene ? `${path.includes('?') ? '&' : '?'}scene=${encodeURIComponent(scene)}` : ''}`;
  const res = await fetch(url, {headers: {accept: 'application/json'}, credentials: 'same-origin'});
  if (res.status === 401) { location.hash = '#/welcome'; throw new Error('ログインが必要です'); }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('読み込めませんでした');
  const body = await res.json();
  document.getElementById('demo-ribbon').hidden = !body.demo;
  return body;
}

// ---- アシさん ----
const MOODS = {normal: '通常', smile: '笑顔', concern: '心配', thinking: '考え中', sleepy: '眠い', done: 'お仕事完了'};
function mascot(mood = 'normal', {size = 48, live = false} = {}) {
  const m = MOODS[mood] ? mood : 'normal';
  return h('span', {class: `mascot${live ? ' live' : ''}`, style: `--m:${size}px`, 'aria-hidden': 'true', 'data-mood': m},
    h('img', {src: `brand/face-${m}.webp`, alt: '', width: size, height: size, decoding: 'async'}),
    live && m === 'normal' ? h('img', {class: 'blink', src: 'brand/face-blink.webp', alt: '', width: size, height: size, decoding: 'async'}) : null);
}
const say = (mood, title, ...lines) => h('div', {class: 'say'}, mascot(mood, {size: 56, live: true}),
  h('div', {class: 'say-bubble'}, title ? h('b', {}, title) : null, lines.map(x => h('p', {}, x))));
const emptyState = (mood, title, text) => h('div', {class: 'empty-state'}, mascot(mood, {size: 96, live: true}), h('b', {}, title), text ? h('p', {}, text) : null);
const loadingView = () => h('div', {class: 'loading', 'aria-live': 'polite'}, mascot('normal', {size: 64, live: true}), h('span', {}, 'アシさんが準備しています…'));

// ---- 共通の部品 ----
const dueChip = c => c.dueLevel !== 'none' || c.type === 'task' ? h('span', {class: `chip ${c.dueLevel}`}, c.due) : h('span', {class: 'chip'}, c.due);
const progressTone = k => ({awaiting_my_review: 'accent', my_reply: 'accent', completed: 'ok', cancelled: '', proposed: 'unsure'})[k] ?? '';
const level = c => c.unsure ? 'lv-unsure' : c.dueLevel === 'overdue' ? 'lv-overdue' : c.dueLevel === 'today' ? 'lv-today' : '';
function card(c, {reason = false} = {}) {
  return h('a', {class: `card ${level(c)}`, href: c.href},
    h('div', {class: 'title'}, c.title),
    h('div', {class: 'meta'}, h('span', {}, c.group), h('span', {}, c.who)),
    h('div', {class: 'chips'}, dueChip(c), h('span', {class: `chip ${progressTone(c.progressKey)}`}, c.progress),
      c.unsure && !reason ? h('span', {class: 'chip unsure'}, '要確認') : null),
    reason && c.reason ? h('div', {class: 'reason'}, c.reason) : null);
}
// ホーム用の詰めた行。期限（または届いた時刻）を右に置き、1 件を 2 行に収める。
function item(c, {n, why, reason} = {}) {
  return h('a', {class: `item ${level(c)}`, href: c.href},
    n ? h('span', {class: 'item-n', 'aria-hidden': 'true'}, n) : null,
    h('span', {class: 'item-main'},
      h('span', {class: 'title'}, c.title),
      h('span', {class: 'meta'}, why ? h('b', {class: `why ${c.dueLevel}`}, why) : null, h('span', {}, c.group), h('span', {}, c.who)),
      reason && c.reason ? h('span', {class: 'item-reason'}, c.reason) : null),
    h('span', {class: 'item-side'}, why ? null : dueChip(c)));
}
const head = (title, sub) => h('div', {class: 'page-head'}, h('h1', {}, title), sub ? h('span', {class: 'sub'}, sub) : null);
const more = (href, total) => total > 3 ? h('a', {class: 'more', href}, `すべて見る（${total} 件）`, svg('m9.5 6 6 6-6 6')) : null;

// ---- ホーム ----
const home = {filter: null, mode: localStorage.getItem('asista-home-mode') ?? 'all', data: null};
const FILTERS = [['overdue', '期限切れ', 'danger', 'overdue'], ['today', '今日まで', 'warn', 'today'], ['myReply', '返信する', 'accent', 'my-reply'],
  ['unsure', '要確認', 'unsure', 'unsure']];
const keyOf = c => `${c.type}:${c.id}`;
// 案件別・相手別に並べる対象（決定事項は除く）。セクションの順がそのまま優先度。
const actionable = d => { const seen = new Set(), out = [];
  for (const s of d.sections) if (s.id !== 'decisions') for (const c of s.items) if (!seen.has(keyOf(c))) { seen.add(keyOf(c)); out.push(c); }
  return out; };

function renderHome() {
  const d = home.data, s = d.counts;
  const hero = h('section', {class: `hero mood-${d.mood}`, 'aria-label': 'アシさんからの案内'},
    mascot(d.mood, {size: 96, live: true}),
    h('div', {class: 'hero-bubble'},
      h('div', {class: 'hero-date'}, d.date),
      h('h1', {}, d.greeting),
      d.message.map(line => h('p', {}, line))));
  const stats = h('div', {class: 'stats', role: 'group', 'aria-label': '件数で絞り込む'}, FILTERS.map(([k, label, tone]) =>
    h('button', {type: 'button', class: `stat ${tone}`, 'aria-pressed': String(home.filter === k), disabled: !s[k],
      onclick: () => { home.filter = home.filter === k ? null : k; renderHome(); }}, h('b', {}, s[k]), h('span', {}, label))));

  let body;
  if (home.filter) {
    const [, label, , sid] = FILTERS.find(f => f[0] === home.filter);
    const sec = d.sections.find(x => x.id === sid);
    body = h('section', {class: 'block'},
      h('div', {class: 'block-head'}, h('h2', {}, label), h('span', {class: 'count'}, `${sec.count} 件`),
        h('button', {type: 'button', class: 'link', onclick: () => { home.filter = null; renderHome(); }}, '絞り込みを解除')),
      h('div', {class: 'items'}, sec.items.map(c => item(c, {reason: sid === 'unsure'}))));
  } else {
    const shown = new Set(d.focus.map(keyOf));
    const focus = h('section', {class: 'block focus'},
      h('div', {class: 'block-head'}, h('h2', {}, d.late ? '朝に取り掛かること' : 'アシさんのおすすめ'),
        d.focusTotal ? h('span', {class: 'count'}, d.focusTotal > 3 ? `上位 3 件／全 ${d.focusTotal} 件` : `${d.focusTotal} 件`) : null),
      d.focus.length ? h('div', {class: 'items'}, d.focus.map((c, i) => item(c, {n: i + 1, why: c.why})))
        : h('div', {class: 'items'}, h('div', {class: 'item clear'}, svg('m5 12.5 4.5 4.5L19 7.5'), h('span', {}, 'おすすめは、すべて片付きました'))));
    const seg = h('div', {class: 'seg mode', role: 'group', 'aria-label': '表示の切り替え'},
      [['all', '全体'], ['group', '案件別'], ['person', '相手別']].map(([v, label]) =>
        h('button', {type: 'button', 'aria-pressed': String(home.mode === v),
          onclick: () => { home.mode = v; localStorage.setItem('asista-home-mode', v); renderHome(); }}, label)));
    body = [focus, seg, home.mode === 'group' ? byGroup(d) : home.mode === 'person' ? byPerson(d) : byCategory(d, shown)];
  }
  app.replaceChildren(hero, stats, ...[body].flat(Infinity).filter(Boolean));
}

function byCategory(d, shown) {
  return d.sections.map(sec => {
    const rest = sec.items.filter(c => !shown.has(keyOf(c)));
    if (!rest.length) return null;
    const list = [h('div', {class: 'items'}, rest.slice(0, 3).map(c => item(c, {reason: sec.id === 'unsure'}))), more(`#/list/${sec.id}`, rest.length)];
    const title = [h('h2', {}, sec.title), h('span', {class: 'count'}, `${rest.length} 件`)];
    if (sec.collapsed) return h('details', {class: `block fold ${sec.id}`}, h('summary', {class: 'block-head'}, title, svg('m6 9.5 6 6 6-6')), list);
    return h('section', {class: `block ${sec.id}`}, h('div', {class: 'block-head'}, title), sec.hint ? h('p', {class: 'hint'}, sec.hint) : null, list);
  });
}
function grouped(d, keyFn) {
  const map = new Map();
  for (const c of actionable(d)) { const k = keyFn(c); if (k == null) continue; if (!map.has(k)) map.set(k, []); map.get(k).push(c); }
  return [...map];
}
const byGroup = d => grouped(d, c => c.groupId).map(([id, xs]) => h('section', {class: 'block'},
  h('div', {class: 'block-head'}, h('h2', {}, xs[0].group), h('span', {class: 'count'}, `${xs.length} 件`)),
  h('div', {class: 'items'}, xs.slice(0, 3).map(c => item(c))), more(`#/conversation/${id}`, xs.length)));
const byPerson = d => {
  const groups = grouped(d, c => c.partner);
  const solo = actionable(d).filter(c => !c.partner);
  return [...groups.map(([name, xs]) => h('section', {class: 'block'},
    h('div', {class: 'block-head'}, h('h2', {}, name), h('span', {class: 'count'}, `${xs.length} 件`)),
    h('div', {class: 'items'}, xs.slice(0, 3).map(c => item(c))), more(`#/list/p:${encodeURIComponent(name)}`, xs.length))),
  solo.length ? h('details', {class: 'block fold'}, h('summary', {class: 'block-head'}, h('h2', {}, '相手のいない事項'),
    h('span', {class: 'count'}, `${solo.length} 件`), svg('m6 9.5 6 6 6-6')), h('div', {class: 'items'}, solo.map(c => item(c, {reason: true})))) : null];
};

// ---- 画面 ----
const views = {
  async home() {
    home.data = await api('home');
    renderHome();
    return null;
  },
  async list(_, key) {
    const d = await api('home');
    const k = decodeURIComponent(key ?? '');
    const sec = d.sections.find(s => s.id === k);
    const person = k.startsWith('p:') ? k.slice(2) : null;
    const items = sec ? sec.items : person ? actionable(d).filter(c => c.partner === person) : null;
    if (!items) return notFound();
    return [back('#/', 'ホーム'), head(sec ? sec.title : `${person}`, `${items.length} 件`),
      items.length ? h('div', {class: 'list'}, items.map(c => card(c, {reason: sec?.id === 'unsure'}))) : emptyState('done', 'ここには何もありません')];
  },
  async tasks(q) {
    const view = q.get('view') ?? 'mine';
    const d = await api(`tasks?view=${encodeURIComponent(view)}`);
    const tab = (k, label) => h('a', {href: `#/tasks?view=${k}`, 'aria-current': d.view === k ? 'page' : null}, label, h('b', {}, d.counts[k]));
    return [head('タスク'),
      h('nav', {class: 'tabs', 'aria-label': 'タスクの種類'}, tab('mine', '自分'), tab('theirs', '相手'), tab('review', '確認待ち'), tab('done', '完了')),
      d.items.length ? h('div', {class: 'list'}, d.items.map(c => card(c)))
        : emptyState(view === 'done' ? 'thinking' : 'done', view === 'done' ? 'まだ完了したタスクはありません' : 'この一覧は空っぽです',
          view === 'done' ? null : '猫の手が必要なときは、いつでもどうぞ。')];
  },
  async task(_, id) {
    const t = await api(`tasks/${id}`);
    if (!t) return notFound();
    const low = t.confidence < 0.7;
    return [back('#/tasks'),
      h('h1', {class: 'detail-title'}, t.title),
      h('div', {class: 'chips'}, dueChip(t), ' ', h('span', {class: `chip ${progressTone(t.progressKey)}`}, t.progress),
        t.unsure ? [' ', h('span', {class: 'chip unsure'}, '要確認')] : null),
      t.reason ? say('thinking', null, t.reason) : t.dueLevel === 'overdue' ? say('concern', null, '期限を過ぎています。先方に一言入れておくだけでも安心ですよ。') : null,
      h('div', {class: 'panel'}, h('dl', {class: 'rows'},
        row('担当者', t.assignee), row('依頼者', t.requester), row('期限', t.dueDetail), row('進捗', t.progress),
        row('グループ', h('a', {href: `#/conversation/${t.groupId}`}, t.group)),
        t.strength ? row('約束の強さ', t.strength) : null,
        row('AI の確信度', h('div', {class: `meter ${low ? 'low' : ''}`}, h('i', {}, h('b', {style: `width:${Math.round(t.confidence * 100)}%`})),
          `${t.confidenceLabel}（${Math.round(t.confidence * 100)}%）`)))),
      t.summary ? [h('h2', {class: 'h-block'}, '関連する会話の要約'),
        h('div', {class: 'panel pad summary'}, h('p', {class: 'topic'}, t.summary.topic), h('p', {}, t.summary.situation), h('div', {class: 'at'}, `${t.summary.at}の解析`))] : null,
      evidenceView(t.evidence),
      h('h2', {class: 'h-block'}, '変更履歴'),
      t.history.length ? h('div', {class: 'panel pad'}, h('ol', {class: 'timeline'}, t.history.map(x => h('li', {}, h('time', {}, x.at), x.text))))
        : h('div', {class: 'notice'}, '履歴はありません')];
  },
  async request(_, id) {
    const r = await api(`requests/${id}`);
    if (!r) return notFound();
    return [back('#/'), h('h1', {class: 'detail-title'}, r.title),
      h('div', {class: 'chips'}, h('span', {class: `chip ${progressTone(r.progressKey)}`}, r.progress), r.unsure ? [' ', h('span', {class: 'chip unsure'}, '要確認')] : null),
      h('div', {class: 'panel'}, h('dl', {class: 'rows'}, row('依頼した人', r.requester), row('依頼された人', r.addressee),
        row('届いた時刻', r.due), row('グループ', h('a', {href: `#/conversation/${r.groupId}`}, r.group)),
        row('AI の確信度', `${r.confidenceLabel}（${Math.round(r.confidence * 100)}%）`))),
      evidenceView(r.evidence)];
  },
  async conversations() {
    const d = await api('conversations');
    return [head('会話'), d.items.length ? h('div', {class: 'list'}, d.items.map(g => h('a', {class: 'card conv', href: g.href},
      h('div', {class: 'name'}, g.name),
      h('div', {class: 'topic'}, g.topic), g.situation ? h('div', {class: 'situation'}, g.situation) : null,
      h('div', {class: 'chips'}, h('span', {class: 'chip'}, `未完了 ${g.openTasks}`), h('span', {class: 'chip'}, `返事待ち ${g.waiting}`),
        g.saving !== 'on' ? h('span', {class: 'chip danger'}, '保存停止中') : null, g.ai !== 'on' ? h('span', {class: 'chip'}, 'AI オフ') : null,
        h('span', {class: 'chip'}, `解析 ${g.at}`)))))
      : emptyState('normal', 'まだ会話がありません', 'グループで連携すると、ここに要約が並びます。')];
  },
  async conversation(_, id) {
    const c = await api(`conversations/${id}`);
    if (!c) return notFound();
    const s = c.summary;
    return [back('#/conversations', '会話'), h('h1', {class: 'detail-title'}, c.name),
      s ? h('div', {class: 'panel pad summary'}, h('p', {class: 'topic'}, s.topic), h('p', {}, s.situation),
        s.decided.length ? [h('div', {class: 'small'}, '決まったこと'), h('ul', {class: 'bullets'}, s.decided.map(x => h('li', {}, x)))] : null,
        s.unresolved.length ? [h('div', {class: 'small'}, 'まだ決まっていないこと'), h('ul', {class: 'bullets'}, s.unresolved.map(x => h('li', {}, x)))] : null,
        h('div', {class: 'at'}, `${s.at}の解析`)) : h('div', {class: 'notice'}, 'まだ要約がありません'),
      c.facts.length ? [h('h2', {class: 'h-block'}, '決定事項と変更'), h('div', {class: 'panel'}, h('dl', {class: 'rows'}, c.facts.map(f =>
        row(f.title, [f.value ?? '決定', f.replaced.length ? h('div', {class: 'strike'}, `変更前：${f.replaced.join('、')}`) : null, h('div', {class: 'small'}, f.at)]))))] : null,
      c.tasks.length ? [h('h2', {class: 'h-block'}, '未完了のタスク'), h('div', {class: 'list'}, c.tasks.map(x => card(x)))] : null,
      c.requests.length ? [h('h2', {class: 'h-block'}, '返事待ち'), h('div', {class: 'list'}, c.requests.map(x => card(x)))] : null];
  },
  async confirm() {
    const d = await api('confirm');
    return [head('要確認', `${d.items.length} 件`),
      d.items.length ? [say('thinking', `判断に迷っている事項が ${d.items.length} 件あります`, '会話を見て、必要なら相手に確かめてみてください。'),
        h('div', {class: 'list'}, d.items.map(c => card(c, {reason: true})))]
        : emptyState('smile', '迷っている事項はありません', 'すっきりしています。')];
  },
  async settings() {
    const d = await api('settings');
    const u = d.usage;
    const pct = (a, b) => `width:${Math.min(100, Math.round(a / b * 100))}%`;
    return [head('設定'),
      h('h2', {class: 'h-block'}, '利用状況'),
      h('div', {class: 'kpis'},
        h('div', {class: 'kpi'}, h('span', {}, '本日の AI 利用料金'), h('b', {}, yen(u.today)), h('div', {class: 'bar'}, h('b', {style: pct(u.today, d.ai.daily)})),
          h('small', {}, `残り ${yen(u.remainingToday)}（上限 ${yen(d.ai.daily)}）`)),
        h('div', {class: 'kpi'}, h('span', {}, '今月の AI 利用料金'), h('b', {}, yen(u.month)), h('div', {class: 'bar'}, h('b', {style: pct(u.month, d.ai.monthly)})),
          h('small', {}, `残り ${yen(u.remainingMonth)}（上限 ${yen(d.ai.monthly)}）`)),
        h('div', {class: 'kpi'}, h('span', {}, 'API 呼び出し'), h('b', {}, num(u.callsToday)), h('small', {}, `今日（今月 ${num(u.callsMonth)} 回）`)),
        h('div', {class: 'kpi'}, h('span', {}, 'トークン（今月）'), h('b', {}, num(u.tokens.input + u.tokens.output)),
          h('small', {}, `入力 ${num(u.tokens.input)}（うちキャッシュ ${num(u.tokens.cached)}）・出力 ${num(u.tokens.output)}`))),
      h('div', {class: 'panel pad'}, h('h3', {}, 'グループ別（今月）'), h('table', {class: 'table'}, h('tbody', {},
        u.byGroup.map(g => h('tr', {}, h('td', {}, g.name), h('td', {class: 'num'}, `${num(g.calls)} 回`), h('td', {class: 'num'}, yen(g.cost))))))),
      h('h2', {class: 'h-block'}, 'グループ'),
      h('div', {class: 'panel'}, d.groups.map(g => h('div', {class: 'group-row'},
        h('div', {class: 'name'}, g.name),
        h('div', {class: 'chips'}, h('span', {class: `chip ${g.saving === 'on' ? 'ok' : 'danger'}`}, g.saving === 'on' ? '保存中' : '保存停止中'),
          h('span', {class: `chip ${g.ai === 'on' ? 'accent' : ''}`}, g.ai === 'on' ? 'AI 解析オン' : 'AI 解析オフ')),
        h('div', {class: 'facts'}, `最終解析 ${g.lastAnalyzed}・未解析 ${g.pending} 件`),
        g.error ? h('div', {class: 'error'}, `${g.error.label}（${g.error.at}）`) : null))),
      h('p', {class: 'small'}, 'AI 解析のオン・オフと上限の変更は次の版で追加します。いまはグループで /asista ai on・/asista ai off を使います。'),
      h('h2', {class: 'h-block'}, '表示'),
      h('div', {class: 'panel pad'}, h('h3', {}, 'テーマ'), themeSwitch()),
      h('h2', {class: 'h-block'}, 'アシさんの表情'),
      h('div', {class: 'panel pad'}, h('div', {class: 'moods'}, Object.entries(MOODS).map(([k, label]) =>
        h('div', {class: 'mood'}, mascot(k, {size: 56}), h('b', {}, label), h('small', {}, MOOD_USE[k]))))),
      h('h2', {class: 'h-block'}, 'アカウント'),
      h('div', {class: 'panel'}, h('dl', {class: 'rows'}, row('名前', d.account.name), row('権限', d.account.role), row('ログイン', d.account.auth))),
      d.demo ? null : h('button', {type: 'button', class: 'logout', onclick: logout}, 'ログアウト'),
      h('h2', {class: 'h-block'}, 'このアプリについて'),
      h('div', {class: 'panel pad about'},
        h('div', {class: 'about-brand'}, h('img', {src: 'brand/icon-192.png', alt: '', width: 44, height: 44}), h('div', {}, h('b', {}, 'アシさん｜Asista'), h('small', {}, '猫の手、貸します。'))),
        d.about.map(x => h('p', {}, x)),
        h('p', {}, `会話の本文は ${d.retentionDays} 日で自動的に消えます。送信取消された発言は表示しません。`),
        d.demo ? h('a', {class: 'link', href: '#/welcome'}, 'ログイン画面（デザイン見本）を見る') : null),
      d.demo ? [h('h2', {class: 'h-block'}, '場面を切り替える（デモ）'),
        h('div', {class: 'scenes'}, [['', 'いまの時刻'], ['morning', '朝'], ['night', '深夜'], ['done', 'すべて完了']].map(([k, label]) =>
          h('a', {class: `chip${(scene ?? '') === k ? ' accent' : ''}`, href: `${k ? `?scene=${k}` : '?'}#/`}, label)))] : null];
  },
  async welcome() {
    let demo = true;
    try {
      const res = await fetch('api/session', {credentials: 'same-origin', headers: {accept: 'application/json'}});
      if (res.ok) demo = !!(await res.json()).demo;
    } catch {}
    return h('section', {class: 'welcome'},
      h('img', {class: 'welcome-art', src: 'brand/asista-full.webp', alt: 'アシさん（青い羽の生えたメガネ猫）', width: 220, height: 289}),
      h('h1', {}, 'アシさん', h('small', {}, 'Asista')),
      h('p', {class: 'catch'}, '猫の手、貸します。'),
      h('p', {class: 'lead'}, 'LINE の会話から、あなたのやることと返事を整理する秘書です。'),
      demo ? h('a', {class: 'line-login', href: '#/'}, 'LINEでログイン（デモでは使えません）')
        : h('a', {class: 'line-login', href: 'auth/login'}, 'LINEでログイン'),
      h('p', {class: 'small'}, demo ? 'これはデザイン見本です。実際のログインは本番の管理画面で行います。'
        : 'ログインすると、公式アカウントを友だちに追加する選択肢が出ます。グループの閲覧は、そのグループに参加している場合だけです。'),
      demo ? h('a', {class: 'link', href: '#/'}, 'ホームに戻る') : null);
  }
};
const MOOD_USE = {normal: 'ふだん', smile: '朝のあいさつ・うれしいお知らせ', concern: '期限切れ・返事の止まっている件', thinking: '判断に迷っている事項',
  sleepy: '深夜（23〜5 時）', done: '今日の分がすべて完了'};
const row = (k, v) => h('div', {}, h('dt', {}, k), h('dd', {}, v));
const notFound = () => [back('#/'), emptyState('thinking', '見つかりませんでした', '消えたか、表示できない項目のようです。')];

function evidenceView(e) {
  const notes = [];
  if (e.hidden.withdrawn) notes.push(h('div', {class: 'notice'}, `送信取消された発言 ${e.hidden.withdrawn} 件は表示しません。`));
  if (e.hidden.expired) notes.push(h('div', {class: 'notice'}, `保存期間を過ぎた発言 ${e.hidden.expired} 件は表示できません。`));
  return [h('h2', {class: 'h-block'}, '根拠となる発言'),
    e.messages.length ? h('div', {class: 'bubbles'}, e.messages.map(m => h('div', {class: `bubble ${m.mine ? 'mine' : ''}`},
      h('div', {class: 'who'}, `${m.who}・${m.at}`), h('div', {class: 'body'}, m.body)))) : null,
    !e.messages.length && !notes.length ? h('div', {class: 'notice'}, '根拠の発言はありません') : null,
    notes.length ? h('div', {}, notes) : null];
}

function themeSwitch() {
  const cur = localStorage.getItem('asista-theme') ?? 'auto';
  const set = v => { localStorage.setItem('asista-theme', v); applyTheme(); route(); };
  return h('div', {class: 'seg', role: 'group', 'aria-label': 'テーマ'},
    [['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']].map(([v, label]) =>
      h('button', {type: 'button', 'aria-pressed': String(cur === v), onclick: () => set(v)}, label)));
}
function applyTheme() { document.documentElement.dataset.theme = localStorage.getItem('asista-theme') ?? 'auto'; }
async function logout() {
  await fetch('auth/logout', {method: 'POST', credentials: 'same-origin', headers: {origin: location.origin}});
  location.hash = '#/welcome';
  route();
}

// ---- ルーティング（#/画面/ID?条件） ----
async function route() {
  const [path, query] = (location.hash.slice(1) || '/').split('?');
  const [, name = '', id] = path.split('/');
  const key = views[name] ? name || 'home' : 'home';
  const nav = {task: 'tasks', request: 'home', list: 'home', conversation: 'conversations', welcome: 'settings'}[key] ?? key;
  document.body.dataset.page = key;
  for (const a of document.querySelectorAll('[data-nav]'))
    if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  if (key !== 'home') home.filter = null;
  const slow = setTimeout(() => app.replaceChildren(loadingView()), 150);
  try {
    const nodes = await views[key](new URLSearchParams(query ?? ''), id);
    clearTimeout(slow);
    if (nodes) app.replaceChildren(...[nodes].flat(Infinity).filter(Boolean));
  } catch (err) {
    clearTimeout(slow);
    if ((location.hash || '#/') !== '#/welcome' && /ログイン/.test(err.message || '')) {
      const nodes = await views.welcome();
      app.replaceChildren(...[nodes].flat(Infinity).filter(Boolean));
    } else app.replaceChildren(emptyState('concern', err.message || '読み込めませんでした', '少し時間をおいて、もう一度開いてみてください。'));
  }
  window.scrollTo(0, 0);
  if (key !== 'home') app.focus({preventScroll: true});
  updateBadge();
}
async function updateBadge() {
  try {
    const d = home.data ?? await api('home');
    const b = document.getElementById('confirm-badge');
    b.textContent = d.counts.unsure; b.hidden = !d.counts.unsure;
  } catch {}
}
applyTheme();
window.addEventListener('hashchange', route);
route();
