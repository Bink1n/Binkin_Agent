import { EventEmitter } from 'events'
import { homedir } from 'os'
import * as pty from '@lydell/node-pty'
import type { AgentInfo, AgentState, SpawnRequest } from '../shared/types'
import type { Hive } from './hive'

const ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]/g
const ASK = /(\(y\/n\)|\[y\/n\]|do you want to|approve|proceed\?|press enter)/i
const IDLE_AFTER_MS = 2500

interface Live {
  info: AgentInfo
  proc: pty.IPty
  timer?: NodeJS.Timeout
}

export class SessionManager extends EventEmitter {
  private agents = new Map<string, Live>()

  constructor(private hive: Hive) {
    super()
  }

  spawn(req: SpawnRequest): AgentInfo {
    const base = req.name.trim().replace(/[^a-z0-9_-]/gi, '-').toLowerCase() || 'cat'
    let id = base
    for (let n = 2; this.agents.has(id); n++) id = `${base}-${n}`

    const p = this.hive.register(id)
    const win = process.platform === 'win32'
    const shell = win ? 'powershell.exe' : process.env.SHELL || '/bin/bash'
    const args = win
      ? req.command ? ['-NoLogo', '-Command', req.command] : ['-NoLogo']
      : req.command ? ['-lc', req.command] : ['-l']

    const proc = pty.spawn(shell, args, {
      name: 'xterm-256color',
      cols: 100,
      rows: 30,
      cwd: req.cwd || homedir(),
      env: {
        ...process.env,
        PURRFICE_AGENT: id,
        PURRFICE_INBOX: p.inbox,
        PURRFICE_OUTBOX: p.outbox,
        PURRFICE_GUIDE: `${p.dir}/README-HIVE.md`
      } as Record<string, string>
    })

    const info: AgentInfo = {
      id, name: id, command: req.command, color: req.color,
      state: 'idle', inbox: p.inbox, outbox: p.outbox
    }
    const live: Live = { info, proc }
    this.agents.set(id, live)

    proc.onData((data) => {
      this.emit('data', id, data)
      const tail = data.replace(ANSI, '')
      // Ignore tiny redraws (cursor, status bar refresh): they are not real work.
      if (tail.trim().length < 4) return
      this.setState(id, ASK.test(tail) ? 'asking' : 'working')
      clearTimeout(live.timer)
      live.timer = setTimeout(() => {
        // Quiet for a while: if it was asking, stay asking; otherwise it is idle.
        if (live.info.state === 'working') this.setState(id, 'idle')
      }, IDLE_AFTER_MS)
    })

    proc.onExit(({ exitCode }) => {
      clearTimeout(live.timer)
      this.setState(id, exitCode === 0 ? 'done' : 'crashed')
      this.emit('exit', id, exitCode)
      this.hive.unregister(id)
      this.agents.delete(id)
    })

    return info
  }

  write(id: string, data: string) {
    this.agents.get(id)?.proc.write(data)
  }

  resize(id: string, cols: number, rows: number) {
    try { this.agents.get(id)?.proc.resize(cols, rows) } catch { /* pty already closed */ }
  }

  kill(id: string) {
    this.agents.get(id)?.proc.kill()
  }

  /** Ends every shell. Called when the app quits so nothing keeps running in the background. */
  killAll() {
    for (const a of this.agents.values()) {
      try { a.proc.kill() } catch { /* already gone */ }
    }
  }

  /** Types a short heads-up into the recipient's terminal. */
  nudge(id: string, text: string) {
    // Plain shell (no command): make it a comment so the shell does not try to run it.
    const shell = !this.agents.get(id)?.info.command
    this.write(id, `${shell ? '# ' : ''}${text}\r`)
  }

  has(id: string) {
    return this.agents.has(id)
  }

  inboxOf(id: string) {
    return this.agents.get(id)?.info.inbox
  }

  private setState(id: string, state: AgentState) {
    const a = this.agents.get(id)
    if (!a && state !== 'done' && state !== 'crashed') return
    if (a) {
      if (a.info.state === state) return
      a.info.state = state
    }
    this.emit('state', id, state)
  }
}
