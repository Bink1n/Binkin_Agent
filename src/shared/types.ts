export type AgentState = 'idle' | 'working' | 'asking' | 'done' | 'crashed'

export interface SpawnRequest {
  name: string
  command: string // empty = plain interactive shell
  color: string // brown | white | black | grey | orange | greywhite
  cwd?: string
}

export interface AgentInfo {
  id: string
  name: string
  command: string
  color: string
  state: AgentState
  inbox: string
  outbox: string
}

export interface Envelope {
  from: string
  to: string
  subject: string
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
}
