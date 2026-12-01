import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { ApiAgents, type TeamMember } from './apiAgents'
import { Hive } from './hive'
import { keystore } from './keystore'
import { Router } from './router'
import { SessionManager } from './sessions'
import type { AgentInfo, Envelope, SpawnRequest } from '../shared/types'

let win: BrowserWindow | null = null
const hive = new Hive(join(app.getPath('userData'), 'hive'))
const sessions = new SessionManager(hive)

/** Everyone in the office, so a boss can see who is there. */
const roster = new Map<string, TeamMember>()
const remember = (info: AgentInfo, kind: string) =>
  roster.set(info.id, { name: info.id, kind, role: info.command, state: info.state })

const apiAgents = new ApiAgents(hive, () => keystore.get(), {
  list: () => [...roster.values()],
  send: (from, to, subject, body) => hive.deliver(from, to, subject, body)
})

const router = new Router({
  hasApi: (id) => apiAgents.has(id),
  isBoss: (id) => apiAgents.isBoss(id),
  chat: (id, text) => apiAgents.chat(id, text),
  note: (id, text) => apiAgents.note(id, text),
  deliver: (from, to, subject, body) => hive.deliver(from, to, subject, body),
  nudgeTerminal: (id, from, subject) => {
    const inbox = sessions.inboxOf(id)
    if (inbox) sessions.nudge(id, `[purrfice] New mail from ${from}: "${subject}". Read it in ${inbox}`)
  }
})

/** Sends to the window, but only while it still exists (a shell can print after the window is closed). */
const toRenderer = (channel: string, ...args: unknown[]) => {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
  win.webContents.send(channel, ...args)
}

const setRosterState = (id: string, state: string) => {
  const m = roster.get(id)
  if (m) m.state = state
}

// terminal agents
sessions.on('data', (id: string, data: string) => toRenderer('agent:data', id, data))
sessions.on('state', (id: string, s: string) => { setRosterState(id, s); toRenderer('agent:state', id, s) })
sessions.on('exit', (id: string, code: number) => { roster.delete(id); toRenderer('agent:exit', id, code) })

// Claude (API) agents
apiAgents.on('state', (id: string, s: string) => { setRosterState(id, s); toRenderer('agent:state', id, s) })
apiAgents.on('user', (id: string, t: string) => toRenderer('agent:user', id, t))
apiAgents.on('chunk', (id: string, t: string) => toRenderer('agent:chunk', id, t))
apiAgents.on('reply', (id: string, u: unknown) => toRenderer('agent:reply', id, u))
apiAgents.on('failed', (id: string, m: string) => toRenderer('agent:chat-error', id, m))
apiAgents.on('note', (id: string, t: string) => toRenderer('agent:note', id, t))
apiAgents.on('exit', (id: string) => { roster.delete(id); toRenderer('agent:exit', id, 0) })

hive.on('envelope', (e: Envelope) => {
  toRenderer('hive:envelope', e)
  void router.route(e)
})

/** Same name rules as the managers, but checked across both kinds so ids never collide. */
function uniqueName(name: string): string {
  const base = name.trim().replace(/[^a-z0-9_-]/gi, '-').toLowerCase() || 'agent'
  let id = base
  for (let n = 2; sessions.has(id) || apiAgents.has(id); n++) id = `${base}-${n}`
  return id
}

ipcMain.handle('agent:spawn', (_e, req: SpawnRequest) => {
  const r = { ...req, name: uniqueName(req.name) }
  if (req.kind === 'api') {
    const info = apiAgents.spawn(r)
    remember(info, req.boss ? 'boss' : 'claude-api')
    return info
  }
  const info = sessions.spawn(r)
  remember(info, 'terminal')
  return info
})
ipcMain.on('agent:write', (_e, id: string, data: string) => sessions.write(id, data))
ipcMain.on('agent:resize', (_e, id: string, cols: number, rows: number) => sessions.resize(id, cols, rows))
ipcMain.on('agent:kill', (_e, id: string) => {
  sessions.kill(id)
  apiAgents.kill(id)
})
ipcMain.handle('hive:send', (_e, to: string, subject: string, body: string) => {
  router.reset() // the person is acting, so automatic conversations get a fresh budget
  return hive.deliver('you', to, subject, body)
})

// API key + chat
ipcMain.handle('key:status', () => keystore.has())
ipcMain.handle('key:set', (_e, key: string) => keystore.set(String(key)))
ipcMain.handle('key:clear', () => keystore.clear())
ipcMain.on('chat:send', (_e, id: string, text: string) => {
  router.reset()
  void apiAgents.chat(id, String(text))
})
ipcMain.on('chat:stop', (_e, id: string) => apiAgents.stop(id))

app.whenReady().then(() => {
  win = new BrowserWindow({
    width: 1440,
    height: 860,
    backgroundColor: '#14202b',
    title: 'Purrfice',
    webPreferences: { preload: join(__dirname, '../preload/index.js') }
  })
  win.on('closed', () => { win = null })
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
})

app.on('before-quit', () => sessions.killAll())
app.on('window-all-closed', () => app.quit())
