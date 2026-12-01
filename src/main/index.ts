import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { ApiAgents } from './apiAgents'
import { Hive } from './hive'
import { keystore } from './keystore'
import { SessionManager } from './sessions'
import type { Envelope, SpawnRequest } from '../shared/types'

let win: BrowserWindow | null = null
const hive = new Hive(join(app.getPath('userData'), 'hive'))
const sessions = new SessionManager(hive)
const apiAgents = new ApiAgents(hive, () => keystore.get())

const toRenderer = (channel: string, ...args: unknown[]) => win?.webContents.send(channel, ...args)

// terminal agents
sessions.on('data', (id: string, data: string) => toRenderer('agent:data', id, data))
sessions.on('state', (id: string, s: string) => toRenderer('agent:state', id, s))
sessions.on('exit', (id: string, code: number) => toRenderer('agent:exit', id, code))

// Claude (API) agents
apiAgents.on('state', (id: string, s: string) => toRenderer('agent:state', id, s))
apiAgents.on('user', (id: string, t: string) => toRenderer('agent:user', id, t))
apiAgents.on('chunk', (id: string, t: string) => toRenderer('agent:chunk', id, t))
apiAgents.on('reply', (id: string, u: unknown) => toRenderer('agent:reply', id, u))
apiAgents.on('failed', (id: string, m: string) => toRenderer('agent:chat-error', id, m))
apiAgents.on('exit', (id: string) => toRenderer('agent:exit', id, 0))

hive.on('envelope', (e: Envelope) => {
  toRenderer('hive:envelope', e)
  if (apiAgents.has(e.to)) {
    // mail to a Claude (API) agent is simply a message to it
    void apiAgents.chat(e.to, `Mail from ${e.from}: ${e.subject}\n\n${e.body ?? ''}`.trim())
    return
  }
  const inbox = sessions.inboxOf(e.to)
  if (inbox) sessions.nudge(e.to, `[purrfice] New mail from ${e.from}: "${e.subject}". Read it in ${inbox}`)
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
  return req.kind === 'api' ? apiAgents.spawn(r) : sessions.spawn(r)
})
ipcMain.on('agent:write', (_e, id: string, data: string) => sessions.write(id, data))
ipcMain.on('agent:resize', (_e, id: string, cols: number, rows: number) => sessions.resize(id, cols, rows))
ipcMain.on('agent:kill', (_e, id: string) => {
  sessions.kill(id)
  apiAgents.kill(id)
})
ipcMain.handle('hive:send', (_e, to: string, subject: string, body: string) =>
  hive.deliver('you', to, subject, body)
)

// API key + chat
ipcMain.handle('key:status', () => keystore.has())
ipcMain.handle('key:set', (_e, key: string) => keystore.set(String(key)))
ipcMain.handle('key:clear', () => keystore.clear())
ipcMain.on('chat:send', (_e, id: string, text: string) => { void apiAgents.chat(id, String(text)) })
ipcMain.on('chat:stop', (_e, id: string) => apiAgents.stop(id))

app.whenReady().then(() => {
  win = new BrowserWindow({
    width: 1440,
    height: 860,
    backgroundColor: '#14202b',
    title: 'Purrfice',
    webPreferences: { preload: join(__dirname, '../preload/index.js') }
  })
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
})

app.on('window-all-closed', () => app.quit())
