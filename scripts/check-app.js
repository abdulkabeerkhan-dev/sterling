'use strict';
// Opens the packaged Sterling.exe with an empty profile, runs the practice briefing, and checks window control loads.
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const dir = path.join(__dirname, '..', 'dist', 'Sterling-win32-x64'), exe = path.join(dir, 'Sterling.exe'), port = 9333;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const probe = path.join(os.tmpdir(), 'sterling-probe.js'), found = path.join(os.tmpdir(), 'sterling-probe.txt');
  fs.writeFileSync(probe, `const n = require(${JSON.stringify(path.join(dir, 'resources', 'app.asar', 'src', 'pc', 'windows.js'))}).list().length; require('fs').writeFileSync(${JSON.stringify(found)}, String(n));`);
  execFileSync(exe, [probe], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 30000 }); console.log('Window control loaded. Open windows:', fs.readFileSync(found, 'utf8'));
  const app = spawn(exe, [`--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'sterling-'))}`, `--remote-debugging-port=${port}`], { stdio: 'inherit' });
  let closed = null; app.on('exit', (code) => { closed = code; });
  try {
    let page; for (let i = 0; i < 60 && !page; i++) { await wait(500); if (closed !== null) throw new Error(`Sterling closed with code ${closed}`); page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null); }
    if (!page) throw new Error('No window opened'); console.log('Window opened:', page.title);
    const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); let id = 0;
    const run = (expression) => new Promise((ok, no) => { const me = ++id; const on = (e) => { const m = JSON.parse(e.data); if (m.id !== me) return; ws.removeEventListener('message', on); if (m.error || m.result.exceptionDetails) no(new Error(JSON.stringify(m.error || m.result.exceptionDetails))); else ok(m.result.result.value); }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: me, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
    await wait(2000); await run("document.querySelector('#w-practice').click()"); await wait(2000);
    const before = await run("document.querySelector('#says').textContent"); await run("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Brief me').click()");
    let said = ''; for (let i = 0; i < 60 && (said.length < 20 || said === before); i++) { await wait(500); said = (await run("document.querySelector('#says').textContent")).trim(); }
    if (said.length < 20 || said === before) throw new Error(`The briefing never started: "${said}"`); console.log('It said:', said);
    if (!(await run("!!document.querySelector('[data-connect=groq] [data-go]')"))) throw new Error('No Groq box in Settings');
    if (closed !== null) throw new Error('Sterling closed early'); console.log('Sterling works.');
  } finally { try { execFileSync('taskkill', ['/pid', String(app.pid), '/t', '/f'], { stdio: 'ignore' }); } catch {} }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
