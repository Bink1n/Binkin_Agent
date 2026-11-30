import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { Hive } from './hive'
import { SessionManager } from './sessions'
import type { Envelope, SpawnRequest } from '../shared/types'

let win: BrowserWindow | null = null
const hive = new Hive(join(app.getPath('userData'), 'hive'))
const sessions = new SessionManager(hive)

const toRenderer = (channel: string, ...args: unknown[]) => win?.webContents.send(channel, ...args)

sessions.on('data', (id: string, data: string) => toRenderer('agent:data', id, data))
sessions.on('state', (id: string, s: string) => toRenderer('agent:state', id, s))
sessions.on('exit', (id: string, code: number) => toRenderer('agent:exit', id, code))

hive.on('envelope', (e: Envelope) => {
  toRenderer('hive:envelope', e)
  const inbox = sessions.inboxOf(e.to)
  if (inbox) sessions.nudge(e.to, `[purrfice] New mail from ${e.from}: "${e.subject}". Read it in ${inbox}`)
})

ipcMain.handle('agent:spawn', (_e, req: SpawnRequest) => sessions.spawn(req))
ipcMain.on('agent:write', (_e, id: string, data: string) => sessions.write(id, data))
ipcMain.on('agent:resize', (_e, id: string, cols: number, rows: number) => sessions.resize(id, cols, rows))
ipcMain.on('agent:kill', (_e, id: string) => sessions.kill(id))
ipcMain.handle('hive:send', (_e, to: string, subject: string, body: string) =>
  hive.deliver('you', to, subject, body)
)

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
