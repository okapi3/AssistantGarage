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

async function api(path) {
  const res = await fetch(`api/${path}`, {headers: {accept: 'application/json'}, credentials: 'same-origin'});
  if (res.status === 401) throw new Error('ログインが必要です');
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('読み込めませんでした');
  const body = await res.json();
  document.getElementById('demo-ribbon').hidden = !body.demo;
  return body;
}

// ---- 共通の部品 ----
const dueChip = c => c.dueLevel !== 'none' || c.type === 'task' ? h('span', {class: `chip ${c.dueLevel}`}, c.due) : h('span', {class: 'chip'}, c.due);
const progressTone = k => ({awaiting_my_review: 'accent', my_reply: 'accent', completed: 'ok', cancelled: '', proposed: 'unsure'})[k] ?? '';
function card(c, {reason = false} = {}) {
  const lv = c.unsure ? 'lv-unsure' : c.dueLevel === 'overdue' ? 'lv-overdue' : c.dueLevel === 'today' ? 'lv-today' : '';
  return h('a', {class: `card ${lv}`, href: c.href},
    h('div', {class: 'title'}, c.title),
    h('div', {class: 'meta'}, h('span', {}, c.group), h('span', {}, c.who)),
    h('div', {class: 'chips'}, dueChip(c), h('span', {class: `chip ${progressTone(c.progressKey)}`}, c.progress),
      c.unsure && !reason ? h('span', {class: 'chip unsure'}, '要確認') : null),
    reason && c.reason ? h('div', {class: 'reason'}, c.reason) : null);
}
const sectionView = (s, opts) => h('section', {class: `section ${s.id}`},
  h('div', {class: 'section-head'}, h('h2', {}, s.title), h('span', {class: 'count'}, `${s.count} 件`), s.hint ? h('span', {class: 'hint'}, s.hint) : null),
  h('div', {class: 'list'}, s.items.map(c => card(c, opts))));
const head = (title, sub) => h('div', {class: 'page-head'}, h('h1', {}, title), sub ? h('span', {class: 'sub'}, sub) : null);

// ---- 画面 ----
const views = {
  async home() {
    const d = await api('home');
    const s = d.counts;
    return [
      h('section', {class: 'brief', 'aria-label': '今日の案内'},
        h('div', {class: 'sign'}, h('span', {class: 'brand-mark', 'aria-hidden': 'true'}, 'ア'), 'アシさんより'),
        h('div', {class: 'date'}, d.date),
        h('h1', {}, d.greeting),
        d.briefing.map(line => h('p', {}, line)),
        h('div', {class: 'note'}, d.note)),
      h('div', {class: 'stats'},
        h('a', {class: 'stat danger', href: '#/tasks?view=mine'}, h('b', {}, s.overdue), h('span', {}, '期限切れ')),
        h('a', {class: 'stat warn', href: '#/tasks?view=mine'}, h('b', {}, s.today), h('span', {}, '今日まで')),
        h('a', {class: 'stat accent', href: '#/'}, h('b', {}, s.myReply), h('span', {}, '返信する')),
        h('a', {class: 'stat unsure', href: '#/confirm'}, h('b', {}, s.unsure), h('span', {}, '要確認'))),
      d.sections.filter(x => x.count).map(x => sectionView(x, {reason: x.id === 'unsure'}))
    ];
  },
  async tasks(q) {
    const view = q.get('view') ?? 'mine';
    const d = await api(`tasks?view=${encodeURIComponent(view)}`);
    const tab = (k, label) => h('a', {href: `#/tasks?view=${k}`, 'aria-current': d.view === k ? 'page' : null}, label, h('b', {}, d.counts[k]));
    return [head('タスク'),
      h('nav', {class: 'tabs', 'aria-label': 'タスクの種類'}, tab('mine', '自分'), tab('theirs', '相手'), tab('review', '確認待ち'), tab('done', '完了')),
      d.items.length ? h('div', {class: 'list'}, d.items.map(c => card(c))) : h('div', {class: 'empty'}, 'この一覧にタスクはありません')];
  },
  async task(_, id) {
    const t = await api(`tasks/${id}`);
    if (!t) return notFound();
    const low = t.confidence < 0.7;
    return [back('#/tasks'),
      h('h1', {class: 'detail-title'}, t.title),
      h('div', {class: 'chips'}, dueChip(t), ' ', h('span', {class: `chip ${progressTone(t.progressKey)}`}, t.progress),
        t.unsure ? [' ', h('span', {class: 'chip unsure'}, '要確認')] : null),
      t.reason ? h('div', {class: 'card lv-unsure'}, h('div', {class: 'reason'}, t.reason)) : null,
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
    return [head('会話'), h('div', {class: 'list'}, d.items.map(g => h('a', {class: 'card conv', href: g.href},
      h('div', {class: 'name'}, g.name),
      h('div', {class: 'topic'}, g.topic), g.situation ? h('div', {class: 'situation'}, g.situation) : null,
      h('div', {class: 'chips'}, h('span', {class: 'chip'}, `未完了 ${g.openTasks}`), h('span', {class: 'chip'}, `返事待ち ${g.waiting}`),
        g.saving !== 'on' ? h('span', {class: 'chip danger'}, '保存停止中') : null, g.ai !== 'on' ? h('span', {class: 'chip'}, 'AI オフ') : null,
        h('span', {class: 'chip'}, `解析 ${g.at}`)))))];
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
      h('p', {class: 'small'}, 'AI が判断に迷った事項です。会話を見て、必要なら相手に確かめてください（訂正機能は次の版で追加します）。'),
      d.items.length ? h('div', {class: 'list'}, d.items.map(c => card(c, {reason: true}))) : h('div', {class: 'empty'}, '確認が必要な事項はありません')];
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
      h('h2', {class: 'h-block'}, 'アカウント'),
      h('div', {class: 'panel'}, h('dl', {class: 'rows'}, row('名前', d.account.name), row('権限', d.account.role), row('ログイン', d.account.auth))),
      h('p', {class: 'small'}, `会話の本文は ${d.retentionDays} 日で自動的に消えます。送信取消された発言は表示しません。`)];
  }
};
const row = (k, v) => h('div', {}, h('dt', {}, k), h('dd', {}, v));
const notFound = () => [back('#/'), h('div', {class: 'empty'}, '見つかりませんでした')];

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

// ---- ルーティング（#/画面/ID?条件） ----
async function route() {
  const [path, query] = (location.hash.slice(1) || '/').split('?');
  const [, name = '', id] = path.split('/');
  const key = name || 'home';
  const view = views[key] ?? views.home;
  const nav = {task: 'tasks', request: 'home', conversation: 'conversations'}[key] ?? key;
  for (const a of document.querySelectorAll('[data-nav]'))
    if (a.dataset.nav === nav) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  try {
    const nodes = await view(new URLSearchParams(query ?? ''), id);
    app.replaceChildren(...[nodes].flat(Infinity).filter(Boolean));
  } catch (err) {
    app.replaceChildren(h('div', {class: 'empty'}, err.message || '読み込めませんでした'));
  }
  window.scrollTo(0, 0);
  if (key !== 'home') app.focus({preventScroll: true});
  updateBadge();
}
async function updateBadge() {
  try {
    const d = await api('home');
    const b = document.getElementById('confirm-badge');
    b.textContent = d.counts.unsure; b.hidden = !d.counts.unsure;
  } catch {}
}
applyTheme();
window.addEventListener('hashchange', route);
route();
