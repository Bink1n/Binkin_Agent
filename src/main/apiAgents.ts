import { EventEmitter } from 'events'
import type { AgentInfo, AgentState, SpawnRequest, Usage } from '../shared/types'
import type { Hive } from './hive'

/** Models offered in the UI. Change these if Anthropic renames them. First one is the default (cheapest). */
export const MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']

const API_URL = process.env.PURRFICE_API_URL ?? 'https://api.anthropic.com/v1/messages'
const MAX_HISTORY = 20 // messages kept per agent, so a long chat does not get expensive
const MAX_TOKENS = 1500 // cap on one reply
const DONE_FOR_MS = 4000 // how long the character celebrates before going back to sleep

interface Msg { role: 'user' | 'assistant'; content: string }
interface Live {
  info: AgentInfo
  model: string
  system: string
  history: Msg[]
  abort?: AbortController
}

/**
 * Agents that talk to Claude through the Messages API instead of a terminal.
 * Events: state(id, state) · user(id, text) · chunk(id, text) · reply(id, usage) · failed(id, message) · exit(id)
 */
export class ApiAgents extends EventEmitter {
  private agents = new Map<string, Live>()

  constructor(private hive: Hive, private getKey: () => string | null) {
    super()
  }

  has(id: string) {
    return this.agents.has(id)
  }

  spawn(req: SpawnRequest): AgentInfo {
    const base = req.name.trim().replace(/[^a-z0-9_-]/gi, '-').toLowerCase() || 'agent'
    let id = base
    for (let n = 2; this.agents.has(id); n++) id = `${base}-${n}`

    const p = this.hive.register(id)
    const role = req.command.trim()
    const info: AgentInfo = {
      id, name: id, command: role, color: req.color, state: 'idle',
      inbox: p.inbox, outbox: p.outbox, kind: 'api'
    }
    this.agents.set(id, {
      info,
      model: MODELS.includes(req.model ?? '') ? (req.model as string) : MODELS[0],
      system:
        `You are "${id}", a member of a small AI office called Purrfice. ` +
        'Keep answers short and practical unless asked for more. Reply in the language the person writes in.' +
        (role ? `\n\nYour role:\n${role}` : ''),
      history: []
    })
    return info
  }

  async chat(id: string, text: string): Promise<void> {
    const a = this.agents.get(id)
    if (!a) return
    if (a.abort) {
      this.emit('failed', id, 'Still replying. Wait for it to finish, or press Stop.')
      return
    }
    const key = this.getKey()
    if (!key) {
      this.emit('failed', id, 'No API key saved yet. Click "API key" at the top to add one.')
      return
    }

    this.emit('user', id, text)
    a.history.push({ role: 'user', content: text })
    while (a.history.length > MAX_HISTORY) a.history.shift()
    while (a.history.length && a.history[0].role !== 'user') a.history.shift() // must start with a user turn

    const ctl = new AbortController()
    a.abort = ctl
    this.setState(id, 'working')
    let reply = ''
    const usage: Usage = { input: 0, output: 0 }

    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: a.model, max_tokens: MAX_TOKENS, stream: true, system: a.system, messages: a.history
        })
      })
      if (!res.ok) throw new Error(await readError(res))
      if (!res.body) throw new Error('The API sent an empty response.')

      await readStream(res.body, (ev) => {
        if (ev.type === 'message_start') usage.input = ev.message?.usage?.input_tokens ?? 0
        else if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
          reply += ev.delta.text
          this.emit('chunk', id, ev.delta.text)
        } else if (ev.type === 'message_delta') usage.output = ev.usage?.output_tokens ?? usage.output
        else if (ev.type === 'error') throw new Error(ev.error?.message ?? 'The stream reported an error.')
      })

      a.history.push({ role: 'assistant', content: reply || '(no text)' })
      this.emit('reply', id, usage)
      this.setState(id, 'done')
      this.settle(id, DONE_FOR_MS)
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        if (reply) a.history.push({ role: 'assistant', content: reply })
        else a.history.pop()
        this.emit('reply', id, usage)
        this.setState(id, 'idle')
      } else {
        a.history.pop() // drop the failed turn so a retry starts clean
        this.emit('failed', id, (err as Error).message)
        this.setState(id, 'crashed')
        this.settle(id, 5000)
      }
    } finally {
      a.abort = undefined
    }
  }

  stop(id: string) {
    this.agents.get(id)?.abort?.abort()
  }

  kill(id: string) {
    const a = this.agents.get(id)
    if (!a) return
    a.abort?.abort()
    this.hive.unregister(id)
    this.agents.delete(id)
    this.emit('exit', id)
  }

  inboxOf(id: string) {
    return this.agents.get(id)?.info.inbox
  }

  private setState(id: string, state: AgentState) {
    const a = this.agents.get(id)
    if (!a || a.info.state === state) return
    a.info.state = state
    this.emit('state', id, state)
  }

  /** After a celebration or an error, go back to resting. */
  private settle(id: string, ms: number) {
    setTimeout(() => {
      const a = this.agents.get(id)
      if (a && (a.info.state === 'done' || a.info.state === 'crashed')) this.setState(id, 'idle')
    }, ms)
  }
}

async function readError(res: Response): Promise<string> {
  const raw = await res.text()
  let msg = raw.slice(0, 300)
  try { msg = JSON.parse(raw)?.error?.message ?? msg } catch { /* not JSON */ }
  if (res.status === 401) return 'The API rejected your key (401). Check it under "API key".'
  return `${res.status}: ${msg}`
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StreamEvent = { type: string; [k: string]: any }

/** Reads a server-sent-events stream and calls onEvent for each JSON event. */
async function readStream(body: ReadableStream<Uint8Array>, onEvent: (ev: StreamEvent) => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
    let i: number
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i)
      buf = buf.slice(i + 2)
      const line = block.split('\n').find((l) => l.startsWith('data: '))
      if (line) onEvent(JSON.parse(line.slice(6)))
    }
  }
}
