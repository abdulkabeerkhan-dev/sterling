'use strict';
// Finds, moves and closes other programs' windows, by calling Windows itself. Positions are real screen pixels.
const path = require('path');
const koffi = require('koffi');

const user = koffi.load('user32.dll'), dwm = koffi.load('dwmapi.dll'), kernel = koffi.load('kernel32.dll'), power = koffi.load('powrprof.dll');
const RECT = koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
const Each = koffi.proto('bool __stdcall EachWindow(intptr hwnd, intptr extra)');
const fn = {
  EnumWindows: user.func('bool __stdcall EnumWindows(EachWindow *each, intptr extra)'),
  IsWindow: user.func('bool __stdcall IsWindow(intptr h)'),
  IsWindowVisible: user.func('bool __stdcall IsWindowVisible(intptr h)'),
  IsIconic: user.func('bool __stdcall IsIconic(intptr h)'),
  IsZoomed: user.func('bool __stdcall IsZoomed(intptr h)'),
  GetWindowTextW: user.func('int __stdcall GetWindowTextW(intptr h, _Out_ uint16 *text, int size)'),
  GetClassNameW: user.func('int __stdcall GetClassNameW(intptr h, _Out_ uint16 *text, int size)'),
  GetWindowRect: user.func('bool __stdcall GetWindowRect(intptr h, _Out_ RECT *r)'),
  GetWindowLongW: user.func('int32 __stdcall GetWindowLongW(intptr h, int which)'),
  GetWindowThreadProcessId: user.func('uint32 __stdcall GetWindowThreadProcessId(intptr h, _Out_ uint32 *pid)'),
  SetWindowPos: user.func('bool __stdcall SetWindowPos(intptr h, intptr after, int x, int y, int w, int t, uint32 flags)'),
  ShowWindowAsync: user.func('bool __stdcall ShowWindowAsync(intptr h, int how)'),
  SetForegroundWindow: user.func('bool __stdcall SetForegroundWindow(intptr h)'),
  PostMessageW: user.func('bool __stdcall PostMessageW(intptr h, uint32 msg, intptr a, intptr b)'),
  keybd_event: user.func('void __stdcall keybd_event(uint8 key, uint8 scan, uint32 flags, uintptr extra)'),
  LockWorkStation: user.func('bool __stdcall LockWorkStation()'),
  DwmGetWindowAttribute: dwm.func('int32 __stdcall DwmGetWindowAttribute(intptr h, uint32 what, _Out_ uint32 *value, uint32 size)'),
  DwmFrame: dwm.func('int32 __stdcall DwmGetWindowAttribute(intptr h, uint32 what, _Out_ RECT *value, uint32 size)'),
  OpenProcess: kernel.func('intptr __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'),
  CloseHandle: kernel.func('bool __stdcall CloseHandle(intptr h)'),
  QueryFullProcessImageNameW: kernel.func('bool __stdcall QueryFullProcessImageNameW(intptr h, uint32 flags, _Out_ uint16 *text, _Inout_ uint32 *size)'),
  SetSuspendState: power.func('bool __stdcall SetSuspendState(bool hibernate, bool force, bool noWake)'),
};

const read = (call, size = 512) => { const b = new Uint16Array(size), n = call(b); return n > 0 ? String.fromCharCode(...b.subarray(0, n)) : ''; };
const NOSIZE = 1, NOMOVE = 2, NOZORDER = 4, NOACTIVATE = 16, ASYNC = 0x4000;
// The desktop, the taskbar and Windows' own pop-ups are not things to move.
const NEVER = /^(Progman|WorkerW|Shell_TrayWnd|Shell_SecondaryTrayWnd|Windows\.UI\.Core\.CoreWindow|NotifyIconOverflowWindow|XamlExplorerHostIslandWindow|ForegroundStaging)$/;

function program(pid) {
  const h = fn.OpenProcess(0x1000, false, pid); if (!h) return '';
  try { const b = new Uint16Array(1024), n = [1024]; return fn.QueryFullProcessImageNameW(h, 0, b, n) ? path.win32.basename(String.fromCharCode(...b.subarray(0, n[0])), '.exe') : ''; } finally { fn.CloseHandle(h); }
}
/** Every normal window, front one first. skip is a list of window ids to leave out. */
function list(skip = []) {
  const out = [], seen = new Map();
  fn.EnumWindows((h) => {
    if (skip.includes(h) || !fn.IsWindowVisible(h)) return true;
    const ex = fn.GetWindowLongW(h, -20); if (ex & 0x80) return true; // tool windows
    const title = read((b) => fn.GetWindowTextW(h, b, 512)); if (!title || NEVER.test(read((b) => fn.GetClassNameW(h, b, 256), 256))) return true;
    const hidden = [0]; if (fn.DwmGetWindowAttribute(h, 14, hidden, 4) === 0 && hidden[0]) return true; // on another virtual desktop, or asleep
    const pid = [0]; fn.GetWindowThreadProcessId(h, pid); if (!seen.has(pid[0])) seen.set(pid[0], program(pid[0]));
    out.push({ id: h, title, app: seen.get(pid[0]), small: fn.IsIconic(h), big: fn.IsZoomed(h), ...rect(h) });
    return true;
  }, 0);
  return out;
}
/** What you see, without the invisible border Windows adds. `edge` is that border. */
function rect(h) {
  const a = {}, b = {}; fn.GetWindowRect(h, a);
  const o = fn.DwmFrame(h, 9, b, 16) === 0 && b.right > b.left ? b : a;
  return { x: o.left, y: o.top, w: o.right - o.left, h: o.bottom - o.top, edge: { l: o.left - a.left, t: o.top - a.top, r: a.right - o.right, b: a.bottom - o.bottom } };
}
const gone = (h) => !fn.IsWindow(h);
/** Puts the visible part of a window at x, y. Leaves its size alone unless w and h are given. */
function place(id, x, y, w, h) {
  const { edge } = rect(id);
  return fn.SetWindowPos(id, 0, Math.round(x - edge.l), Math.round(y - edge.t), w ? Math.round(w + edge.l + edge.r) : 0, h ? Math.round(h + edge.t + edge.b) : 0, NOZORDER | NOACTIVATE | ASYNC | (w ? 0 : NOSIZE));
}
const show = (id, how) => fn.ShowWindowAsync(id, { restore: 9, maximise: 3, minimise: 6 }[how]);
const press = (...keys) => { for (const k of keys) fn.keybd_event(k, 0, 0, 0); for (const k of keys.reverse()) fn.keybd_event(k, 0, 2, 0); };
function focus(id) {
  if (fn.IsIconic(id)) show(id, 'restore');
  press(0x12); // Windows only lets a program change the front window straight after a key press
  fn.SetWindowPos(id, 0, 0, 0, 0, 0, NOSIZE | NOMOVE | ASYNC);
  return fn.SetForegroundWindow(id);
}
/** Asks a window to close, the same as clicking its X. It can still ask to save. */
const close = (id) => fn.PostMessageW(id, 0x10, 0, 0);
module.exports = { list, rect, gone, place, show, focus, close, press, lock: () => fn.LockWorkStation(), sleep: () => fn.SetSuspendState(false, false, false) };
