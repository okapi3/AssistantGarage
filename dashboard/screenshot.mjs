// ダッシュボードのスクリーンショットを撮る開発用スクリプト（架空データのプレビューにだけ使う）。
// 使い方: node dashboard/screenshot.mjs <ベース URL> <出力ディレクトリ>
// ローカルの Google Chrome をヘッドレスで起動し、DevTools Protocol で iPhone 幅（390×844、2 倍）を再現して撮る。
import {spawn} from 'node:child_process';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const [base = 'http://127.0.0.1:8788/admin/', out = 'docs/design/screenshots/v0.4'] = process.argv.slice(2);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const shots = [
  ['01-home', '#/', 'light', true], ['02-home-dark', '#/', 'dark', false], ['03-task-detail', '#/task/2', 'light', true],
  ['04-tasks', '#/tasks?view=mine', 'light', false], ['05-conversations', '#/conversations', 'light', false],
  ['06-conversation-detail', '#/conversation/2', 'light', true], ['07-confirm', '#/confirm', 'light', true],
  ['08-settings', '#/settings', 'light', true], ['09-desktop-home', '#/', 'light', false, {width: 1280, height: 860, mobile: false, deviceScaleFactor: 1}]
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
  for (const [name, hash, theme, full, device] of shots) {
    const dev = device ?? {width: 390, height: 844, mobile: true, deviceScaleFactor: 2};
    await cdp('Emulation.setDeviceMetricsOverride', dev);
    await cdp('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: theme}]});
    await cdp('Page.navigate', {url: base + hash});
    await sleep(900);
    if (full) {
      const {result} = await cdp('Runtime.evaluate', {expression: 'document.documentElement.scrollHeight', returnByValue: true});
      await cdp('Emulation.setDeviceMetricsOverride', {...dev, height: Math.min(Math.max(result.value, dev.height), 4000)});
      await sleep(300);
    }
    const {data} = await cdp('Page.captureScreenshot', {format: 'png'});
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));
    console.log(`${name}.png`);
  }
} finally {
  ws.close();
  chrome.kill();
  await sleep(300);
  rmSync(profile, {recursive: true, force: true});
}
