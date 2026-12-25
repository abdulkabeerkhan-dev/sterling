'use strict';
// Makes a Windows folder with Sterling.exe in it. Works from Windows, Mac or Linux.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const NODE = 'v24.24.0';
/** Node for Windows, straight from nodejs.org, checked against its published fingerprint. */
async function getNode(root) {
  const file = path.join(root, 'node_modules', '.cache', `node-${NODE}.exe`);
  const get = async (name) => { const r = await fetch(`https://nodejs.org/dist/${NODE}/${name}`); if (!r.ok) throw new Error(`nodejs.org answered ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
  const want = (await get('SHASUMS256.txt')).toString().split('\n').find((l) => l.endsWith('  win-x64/node.exe'))?.split(' ')[0];
  const ok = () => fs.existsSync(file) && crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === want;
  if (!ok()) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, await get('win-x64/node.exe')); }
  if (!ok()) throw new Error("The Node download doesn't match its fingerprint.");
  return file;
}
(async () => {
  const { packager } = await import('@electron/packager');
  const root = path.join(__dirname, '..');
  // npm only installs these for the computer it runs on, so fetch the Windows ones.
  const mods = path.join(root, 'node_modules');
  for (const [name, by, file] of [['@ntgcalls/win32-x64', 'ntgcalls', 'ntgcalls.node'], ['@koromix/koffi-win32-x64', 'koffi', 'package.json']]) {
    if (fs.existsSync(path.join(mods, name, file))) continue;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sterling-')), v = JSON.parse(fs.readFileSync(path.join(mods, by, 'package.json'), 'utf8')).optionalDependencies[name];
    execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', `${name}@${v}`, '--silent'], { cwd: tmp, shell: process.platform === 'win32' }); execFileSync('tar', ['xzf', fs.readdirSync(tmp)[0]], { cwd: tmp });
    fs.cpSync(path.join(tmp, 'package'), path.join(mods, name), { recursive: true });
  }
  const out = await packager({ dir: root, out: path.join(root, 'dist'), name: 'Sterling', platform: 'win32', arch: 'x64', overwrite: true, prune: true, asar: { unpack: '**/*.node' }, icon: path.join(root, 'src', 'ui', 'icon.ico'),
    ignore: [/^\/(dist|test|scripts|docs|\.github|\.git)($|\/)/, /^\/\.gitignore$/, /^\/node_modules\/(@ntgcalls|ntgcalls|telegram|websocket|bufferutil|utf-8-validate|\.cache)($|\/)/, /^\/node_modules\/@koromix\/(?!koffi-win32-x64)[^/]+/, /tasks-vision\/(wasm\/mask_tracker|.*\.(map|cjs)$|vision_bundle\.js$)/, /\/koffi\/(doc|vendor)($|\/)/, /\/koffi\/src\/.*\.(cc|hh|h|S|asm|def|txt|inc)$/], win32metadata: { CompanyName: 'Sterling', FileDescription: 'Sterling', ProductName: 'Sterling' } });
  // The calls helper: one bundled file, the call engine, and Node to run them.
  const own = path.join(out[0], 'resources', 'calls');
  require('esbuild').buildSync({ entryPoints: [path.join(root, 'src', 'calls', 'worker.js')], outfile: path.join(own, 'worker.js'), bundle: true, platform: 'node', target: 'node24', external: ['ntgcalls'], legalComments: 'eof', logLevel: 'error' });
  for (const d of ['ntgcalls', '@ntgcalls/win32-x64']) fs.cpSync(path.join(mods, d), path.join(own, 'node_modules', d), { recursive: true });
  fs.copyFileSync(await getNode(root), path.join(own, 'node.exe'));
  fs.copyFileSync(path.join(mods, 'telegram', 'LICENSE'), path.join(own, 'LICENSE-telegram.txt'));
  const lang = path.join(out[0], 'locales');
  for (const f of fs.readdirSync(lang)) if (f !== 'en-US.pak') fs.rmSync(path.join(lang, f));
  console.log(out[0]);
})();
