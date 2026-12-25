'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('mark', (fn) => ipcRenderer.on('mark', (_e, x) => fn(x)));
