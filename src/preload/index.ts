import { contextBridge, ipcRenderer } from 'electron'
import type { PurrficeApi } from '../shared/types'

const api: PurrficeApi = {
  spawn: (req) => ipcRenderer.invoke('agent:spawn', req),
  write: (id, data) => ipcRenderer.send('agent:write', id, data),
  resize: (id, cols, rows) => ipcRenderer.send('agent:resize', id, cols, rows),
  kill: (id) => ipcRenderer.send('agent:kill', id),
  send: (to, subject, body) => ipcRenderer.invoke('hive:send', to, subject, body),
  onData: (cb) => { ipcRenderer.on('agent:data', (_e, id, d) => cb(id, d)) },
  onState: (cb) => { ipcRenderer.on('agent:state', (_e, id, s) => cb(id, s)) },
  onExit: (cb) => { ipcRenderer.on('agent:exit', (_e, id, c) => cb(id, c)) },
  onEnvelope: (cb) => { ipcRenderer.on('hive:envelope', (_e, env) => cb(env)) },
  keyStatus: () => ipcRenderer.invoke('key:status'),
  setKey: (key) => ipcRenderer.invoke('key:set', key),
  clearKey: () => ipcRenderer.invoke('key:clear'),
  chat: (id, text) => ipcRenderer.send('chat:send', id, text),
  stop: (id) => ipcRenderer.send('chat:stop', id),
  onUser: (cb) => { ipcRenderer.on('agent:user', (_e, id, t) => cb(id, t)) },
  onChunk: (cb) => { ipcRenderer.on('agent:chunk', (_e, id, t) => cb(id, t)) },
  onReply: (cb) => { ipcRenderer.on('agent:reply', (_e, id, u) => cb(id, u)) },
  onChatError: (cb) => { ipcRenderer.on('agent:chat-error', (_e, id, m) => cb(id, m)) },
  onNote: (cb) => { ipcRenderer.on('agent:note', (_e, id, t) => cb(id, t)) }
}

contextBridge.exposeInMainWorld('api', api)
