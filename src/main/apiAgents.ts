import { EventEmitter } from 'events'
import type { AgentInfo, AgentState, SpawnRequest, Usage } from '../shared/types'
import type { Hive } from './hive'

/** Models offered in the UI. Change these if Anthropic renames them. First one is the default (cheapest). */
export const MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']

const API_URL = process.env.PURRFICE_API_URL ?? 'https://api.anthropic.com/v1/messages'
const MAX_HISTORY = 24 // messages kept per agent, so a long chat does not get expensive
const MAX_TOKENS = 1500 // cap on one reply
const MAX_ROUNDS = 6 // a boss may call tools this many times in a row, then it must answer
const DONE_FOR_MS = 4000 // how long the character celebrates before going back to sleep

type Block =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
interface Msg { role: 'user' | 'assistant'; content: string | Block[] }

export interface TeamMember { name: string; kind: string; role: string; state: string }
/** What a boss needs to know about the office. Provided by the main process. */
export interface Team {
  list(): TeamMember[]
  send(from: string, to: string, subject: string, body: string): boolean
}

interface Live {
  info: AgentInfo
  model: string
  system: string
  boss: boolean
  history: Msg[]
  abort?: AbortController
}

const TOOLS = [
  {
    name: 'list_team',
    description: 'List the other agents in the office: their name, kind, role and what they are doing right now.',
    input_schema: { type: 'object', properties: {}, required: [] }
  },
  {
    name: 'delegate',
    description:
      'Send a task to one agent by mail. Be specific and give one task per message. ' +
      'The agent answers later; its reply arrives as a new message that starts with "Mail from <name>".',
    input_schema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Exact name of the agent, as shown by list_team.' },
        task: { type: 'string', description: 'What you want done, with all the context they need.' }
      },
      required: ['to', 'task']
    }
  }
]

/**
 * Agents that talk to Claude through the Messages API instead of a terminal.
 * A "boss" also gets tools to see the team and hand out work.
 * Events: state(id, state) · user(id, text) · chunk(id, text) · reply(id, usage) · failed(id, message) · note(id, text) · exit(id)
 */
export class ApiAgents extends EventEmitter {
  private agents = new Map<string, Live>()

  constructor(private hive: Hive, private getKey: () => string | null, private team: Team) {
    super()
  }

  has(id: string) {
    return this.agents.has(id)
  }

  isBoss(id: string) {
    return this.agents.get(id)?.boss ?? false
  }

  /** A small grey line in the agent's chat panel (for example "Delegated to dev"). */
  note(id: string, text: string) {
    this.emit('note', id, text)
  }

  spawn(req: SpawnRequest): AgentInfo {
    const base = req.name.trim().replace(/[^a-z0-9_-]/gi, '-').toLowerCase() || 'agent'
    let id = base
    for (let n = 2; this.agents.has(id); n++) id = `${base}-${n}`

    const p = this.hive.register(id)
    const role = req.command.trim()
    const boss = !!req.boss
    const info: AgentInfo = {
      id, name: id, command: role, color: req.color, state: 'idle',
      inbox: p.inbox, outbox: p.outbox, kind: 'api', boss
    }
    const base_ =
      `You are "${id}", a member of a small AI office called Purrfice. ` +
      'Keep answers short and practical unless asked for more. Reply in the language the person writes in.'
    const bossRules =
      `\n\nYou are the boss. You coordinate; you do not do the work yourself. Use list_team to see who is available ` +
      'and delegate to hand out tasks. Delegate only what is needed, one clear task per message, never to yourself. ' +
      'After delegating, tell the person briefly what you handed out and to whom, then wait: replies come back as messages ' +
      'starting with "Mail from". When you have what you need, answer the person with a short summary.'
    this.agents.set(id, {
      info, boss,
      model: MODELS.includes(req.model ?? '') ? (req.model as string) : MODELS[0],
      system: base_ + (boss ? bossRules : '') + (role ? `\n\nYour role:\n${role}` : ''),
      history: []
    })
    return info
  }

  /** Sends one message and runs the conversation to its end. Resolves with the final answer, or null if it failed. */
  async chat(id: string, text: string): Promise<string | null> {
    const a = this.agents.get(id)
    if (!a) return null
    if (a.abort) {
      this.emit('failed', id, 'Still replying. Wait for it to finish, or press Stop.')
      return null
    }
    const key = this.getKey()
    if (!key) {
      this.emit('failed', id, 'No API key saved yet. Click "API key" at the top to add one.')
      return null
    }

    this.emit('user', id, text)
    this.trim(a)
    const mark = a.history.length // everything from here on is rolled back if the turn fails or is stopped
    a.history.push({ role: 'user', content: text })

    const ctl = new AbortController()
    a.abort = ctl
    this.setState(id, 'working')
    const usage: Usage = { input: 0, output: 0 }
    let answer = ''

    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const turn = await this.callOnce(a, key, ctl.signal, id, usage)
        a.history.push({ role: 'assistant', content: turn.blocks.length ? turn.blocks : '(no text)' })
        answer = turn.text
        if (turn.stop !== 'tool_use') break

        const results: Block[] = []
        for (const b of turn.blocks) {
          if (b.type !== 'tool_use') continue
          const r = this.runTool(a, b.name, b.input)
          results.push({ type: 'tool_result', tool_use_id: b.id, content: r.content, ...(r.error ? { is_error: true } : {}) })
        }
        a.history.push({ role: 'user', content: results })
        if (round === MAX_ROUNDS - 1) this.note(id, `Stopped after ${MAX_ROUNDS} tool rounds.`)
      }
      this.emit('reply', id, usage)
      this.setState(id, 'done')
      this.settle(id, DONE_FOR_MS)
      return answer
    } catch (err) {
      a.history.length = mark // drop the half-finished turn so the next message starts clean
      if ((err as Error).name === 'AbortError') {
        this.emit('reply', id, usage)
        this.setState(id, 'idle')
      } else {
        this.emit('failed', id, (err as Error).message)
        this.setState(id, 'crashed')
        this.settle(id, 5000)
      }
      return null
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

  /** One request to the API, streamed. Text is emitted as it arrives; tool calls are collected. */
  private async callOnce(a: Live, key: string, signal: AbortSignal, id: string, usage: Usage) {
    const res = await fetch(API_URL, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: a.model, max_tokens: MAX_TOKENS, stream: true, system: a.system, messages: a.history,
        ...(a.boss ? { tools: TOOLS } : {})
      })
    })
    if (!res.ok) throw new Error(await readError(res))
    if (!res.body) throw new Error('The API sent an empty response.')

    const parts: { type: string; text: string; id: string; name: string; json: string }[] = []
    let stop = ''
    await readStream(res.body, (ev) => {
      if (ev.type === 'message_start') usage.input += ev.message?.usage?.input_tokens ?? 0
      else if (ev.type === 'content_block_start') {
        const cb = ev.content_block ?? {}
        parts[ev.index] = { type: cb.type, text: '', id: cb.id ?? '', name: cb.name ?? '', json: '' }
      } else if (ev.type === 'content_block_delta') {
        const p = parts[ev.index]
        if (!p) return
        if (ev.delta?.type === 'text_delta') {
          p.text += ev.delta.text
          this.emit('chunk', id, ev.delta.text)
        } else if (ev.delta?.type === 'input_json_delta') p.json += ev.delta.partial_json ?? ''
      } else if (ev.type === 'message_delta') {
        usage.output += ev.usage?.output_tokens ?? 0
        stop = ev.delta?.stop_reason ?? stop
      } else if (ev.type === 'error') throw new Error(ev.error?.message ?? 'The stream reported an error.')
    })

    const blocks: Block[] = []
    for (const p of parts) {
      if (!p) continue
      if (p.type === 'text' && p.text) blocks.push({ type: 'text', text: p.text })
      else if (p.type === 'tool_use') {
        let input: Record<string, unknown> = {}
        try { input = p.json ? JSON.parse(p.json) : {} } catch { /* cut off by max_tokens: run it with no input */ }
        blocks.push({ type: 'tool_use', id: p.id, name: p.name, input })
      }
    }
    const text = blocks.map((b) => (b.type === 'text' ? b.text : '')).join('')
    return { blocks, text, stop }
  }

  private runTool(a: Live, name: string, input: Record<string, unknown>): { content: string; error?: boolean } {
    if (!a.boss) return { content: 'Tools are not available to you.', error: true }
    const others = this.team.list().filter((m) => m.name !== a.info.id)
    if (name === 'list_team') return { content: JSON.stringify(others) }
    if (name === 'delegate') {
      const to = String(input.to ?? '').trim()
      const task = String(input.task ?? '').trim()
      if (!to || !task) return { content: 'Both "to" and "task" are required.', error: true }
      if (to === a.info.id) return { content: 'You cannot delegate to yourself.', error: true }
      if (!this.team.send(a.info.id, to, `Task from ${a.info.id}`, task)) {
        const names = others.map((m) => m.name).join(', ') || 'nobody yet'
        return { content: `There is no agent named "${to}". Available: ${names}.`, error: true }
      }
      this.note(a.info.id, `Delegated to ${to}: ${task.length > 140 ? task.slice(0, 140) + '...' : task}`)
      return { content: `Task sent to ${to}. Their reply will arrive later as a message starting with "Mail from ${to}".` }
    }
    return { content: `Unknown tool "${name}".`, error: true }
  }

  /** History must start with a plain user message (a tool result is useless without its tool call). */
  private trim(a: Live) {
    while (a.history.length >= MAX_HISTORY) a.history.shift()
    while (a.history.length && !(a.history[0].role === 'user' && typeof a.history[0].content === 'string')) a.history.shift()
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
