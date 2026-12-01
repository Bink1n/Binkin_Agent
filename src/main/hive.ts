import { EventEmitter } from 'events'
import { existsSync, mkdirSync, readFileSync, unlinkSync, watch, writeFileSync, FSWatcher } from 'fs'
import { join } from 'path'
import type { Envelope } from '../shared/types'

/**
 * The hive is a folder of plain files.
 *   <root>/agents/<name>/inbox/   messages for the agent
 *   <root>/agents/<name>/outbox/  agent drops {to, subject, body} .json here
 * The router (this class) moves outbox files into the recipient's inbox.
 */
export class Hive extends EventEmitter {
  private watchers = new Map<string, FSWatcher>()

  constructor(readonly root: string) {
    super()
    mkdirSync(root, { recursive: true })
  }

  paths(name: string) {
    const dir = join(this.root, 'agents', name)
    return { dir, inbox: join(dir, 'inbox'), outbox: join(dir, 'outbox') }
  }

  register(name: string) {
    const p = this.paths(name)
    mkdirSync(p.inbox, { recursive: true })
    mkdirSync(p.outbox, { recursive: true })
    writeFileSync(
      join(p.dir, 'README-HIVE.md'),
      [
        `# You are "${name}" in the Purrfice office`,
        '',
        `To message a teammate, write a JSON file into ${p.outbox}:`,
        '{ "to": "<agent-name>", "subject": "...", "body": "..." }',
        '',
        `Messages for you appear as .json files in ${p.inbox}. Read them, then delete them.`
      ].join('\n')
    )
    this.watchers.get(name)?.close()
    this.watchers.set(
      name,
      watch(p.outbox, (_evt, file) => {
        if (file && file.endsWith('.json')) setTimeout(() => this.drain(name, join(p.outbox, file), 0), 150)
      })
    )
    return p
  }

  unregister(name: string) {
    this.watchers.get(name)?.close()
    this.watchers.delete(name)
  }

  deliver(from: string, to: string, subject: string, body: string): boolean {
    const dest = this.paths(to)
    if (!existsSync(dest.inbox)) return false
    writeFileSync(
      join(dest.inbox, `${Date.now()}-${from}.json`),
      JSON.stringify({ from, to, subject, body, at: new Date().toISOString() }, null, 2)
    )
    const env: Envelope = { from, to, subject, body }
    this.emit('envelope', env)
    return true
  }

  private drain(from: string, file: string, attempt: number) {
    try {
      if (!existsSync(file)) return
      const msg = JSON.parse(readFileSync(file, 'utf8'))
      unlinkSync(file)
      this.deliver(from, String(msg.to), String(msg.subject ?? ''), String(msg.body ?? ''))
    } catch {
      // File may still be mid-write. Retry once.
      if (attempt < 1) setTimeout(() => this.drain(from, file, attempt + 1), 400)
    }
  }
}
