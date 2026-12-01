export type AgentState = 'idle' | 'working' | 'asking' | 'done' | 'crashed'
export type AgentKind = 'terminal' | 'api'

export interface SpawnRequest {
  name: string
  /** terminal agent: the command to run (empty = plain shell). API agent: its role / instructions. */
  command: string
  color: string // which character sheet: person, person2, ...
  cwd?: string
  kind?: AgentKind // default: terminal
  model?: string // API agents only
  boss?: boolean // API agents only: can look at the team and delegate work
}

export interface AgentInfo {
  id: string
  name: string
  command: string
  color: string
  state: AgentState
  inbox: string
  outbox: string
  kind?: AgentKind // unset = terminal
  boss?: boolean
}

export interface Envelope {
  from: string
  to: string
  subject: string
  body?: string
}

export interface Usage {
  input: number
  output: number
}

export interface PurrficeApi {
  spawn(req: SpawnRequest): Promise<AgentInfo>
  write(id: string, data: string): void
  resize(id: string, cols: number, rows: number): void
  kill(id: string): void
  send(to: string, subject: string, body: string): Promise<boolean>
  onData(cb: (id: string, data: string) => void): void
  onState(cb: (id: string, state: AgentState) => void): void
  onExit(cb: (id: string, code: number) => void): void
  onEnvelope(cb: (e: Envelope) => void): void
  // Claude (API) agents
  keyStatus(): Promise<boolean>
  setKey(key: string): Promise<boolean>
  clearKey(): Promise<void>
  chat(id: string, text: string): void
  stop(id: string): void
  onUser(cb: (id: string, text: string) => void): void
  onChunk(cb: (id: string, text: string) => void): void
  onReply(cb: (id: string, usage: Usage) => void): void
  onChatError(cb: (id: string, message: string) => void): void
  onNote(cb: (id: string, text: string) => void): void
}
