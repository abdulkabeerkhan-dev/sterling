'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const names = ['state', 'glance', 'save', 'connect', 'disconnect', 'voices', 'practice', 'ask', 'brief', 'stop', 'confirm', 'hear', 'say', 'link', 'shape', 'full', 'pair', 'decoded', 'share', 'callsCode', 'callsSignIn', 'callsOff', 'callNow', 'hangUp', 'handOn', 'handModel', 'handAct', 'clapped', 'photo'];
contextBridge.exposeInMainWorld('sterling', {
  ...Object.fromEntries(names.map((n) => [n, async (...a) => { const r = await ipcRenderer.invoke(n, ...a); if (r.error) throw new Error(r.error); return r.ok; }])),
  hand: (h) => ipcRenderer.send('hand', h),
  on: (fn) => ipcRenderer.on('sterling', (_e, x) => fn(x)),
});
