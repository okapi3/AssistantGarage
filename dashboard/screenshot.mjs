// ダッシュボードのスクリーンショットを撮る開発用スクリプト（架空データのプレビューにだけ使う）。
// 使い方: node dashboard/screenshot.mjs <ベース URL> <出力ディレクトリ>
// ローカルの Google Chrome をヘッドレスで起動し、DevTools Protocol で iPhone 幅（390×844、2 倍）を再現して撮る。
import {spawn} from 'node:child_process';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const [base = 'http://127.0.0.1:8788/admin/', out = 'docs/design/screenshots/v0.4-brand'] = process.argv.slice(2);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DESKTOP = {width: 1280, height: 860, mobile: false, deviceScaleFactor: 1};
// [ファイル名, パス（?scene と #/画面）, テーマ, ページ全体を撮るか, 画面サイズ, localStorage]
// 撮影の時刻で表示が変わらないよう、場面を指定して撮る（day = 朝 10 時）
const screens = [
  ['home', '?scene=day#/'], ['home-morning', '?scene=morning#/'], ['home-night', '?scene=night#/'], ['home-done', '?scene=done#/'],
  ['task-detail', '?scene=day#/task/2'], ['conversation', '?scene=day#/conversation/2'], ['confirm', '?scene=day#/confirm'],
  ['settings', '?scene=day#/settings'], ['login', '?scene=day#/welcome']
];
const shots = [
  ...screens.flatMap(([name, path]) => [[`${name}-light`, path, 'light', true], [`${name}-dark`, path, 'dark', true]]),
  ['home-person-light', '?scene=day#/', 'light', true, null, {'asista-home-mode': 'person'}],
  ['home-filter-light', '?scene=day#/', 'light', false, null, null, 'document.querySelector(".stat.accent").click()'],
  ['empty-light', '?scene=done#/list/p:example', 'light', false], ['empty-dark', '?scene=done#/list/p:example', 'dark', false],
  ['loading-light', '?scene=day#/', 'light', false, null, null, null, true], ['loading-dark', '?scene=day#/', 'dark', false, null, null, null, true],
  ['desktop-home-light', '?scene=day#/', 'light', false, DESKTOP], ['desktop-home-dark', '?scene=day#/', 'dark', false, DESKTOP]
];

const profile = mkdtempSync(join(tmpdir(), 'asista-shot-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${profile}`,
  '--remote-debugging-port=0', 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  chrome.stderr.on('data', d => { buf += d; const m = buf.match(/ws:\/\/\S+/); if (m) resolve(m[0]); });
  setTimeout(() => reject(new Error('Chrome が起動しない')), 15000);
});
const targets = await (await fetch(wsUrl.replace(/^ws/, 'http').replace(/\/devtools\/browser\/.*/, '/json/list'))).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, {once: true}));
let seq = 0;
const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, m => m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result));
  ws.send(JSON.stringify({id, method, params}));
});
const sleep = ms => new Promise(r => setTimeout(r, ms));

try {
  mkdirSync(out, {recursive: true});
  await cdp('Page.enable');
  for (const [name, hash, theme, full, device, storage, action, noScript] of shots) {
    const dev = device ?? {width: 390, height: 844, mobile: true, deviceScaleFactor: 2};
    await cdp('Emulation.setDeviceMetricsOverride', dev);
    await cdp('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: theme}, {name: 'prefers-reduced-motion', value: 'reduce'}]});
    await cdp('Page.navigate', {url: `${base}?prep=1`});
    await sleep(300);
    await cdp('Runtime.evaluate', {expression: `localStorage.clear(); ${Object.entries(storage ?? {}).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('')}`});
    // 読み込み中の表示は、スクリプトを止めて HTML に書いた初期表示を撮る
    await cdp('Emulation.setScriptExecutionDisabled', {value: !!noScript});
    await cdp('Page.navigate', {url: base + hash});
    await sleep(900);
    await cdp('Emulation.setScriptExecutionDisabled', {value: false});
    if (action) { await cdp('Runtime.evaluate', {expression: action}); await sleep(300); }
    if (full) {
      const {result} = await cdp('Runtime.evaluate', {expression: 'document.documentElement.scrollHeight', returnByValue: true});
      await cdp('Emulation.setDeviceMetricsOverride', {...dev, height: Math.min(Math.max(result.value, dev.height), 4000)});
      await sleep(300);
    }
    const {data} = await cdp('Page.captureScreenshot', {format: 'webp', quality: 90});
    writeFileSync(join(out, `${name}.webp`), Buffer.from(data, 'base64'));
    console.log(`${name}.webp`);
  }
} finally {
  ws.close();
  chrome.kill();
  await sleep(300);
  rmSync(profile, {recursive: true, force: true});
}
