import type { Envelope } from '../shared/types'

/** The parts of the office the router needs. */
export interface RouterDeps {
  hasApi(id: string): boolean
  isBoss(id: string): boolean
  chat(id: string, text: string): Promise<string | null>
  note(id: string, text: string): void
  deliver(from: string, to: string, subject: string, body: string): boolean
  nudgeTerminal(id: string, from: string, subject: string): void
}

/**
 * Decides what happens when mail arrives, and keeps automatic conversations from running away.
 * Every mail that wakes an API agent costs one "step". A step budget is refilled each time YOU act.
 */
export class Router {
  left: number

  constructor(private deps: RouterDeps, private budget = 10) {
    this.left = budget
  }

  /** Call when the person sends something: they are in charge again, so refill the budget. */
  reset() {
    this.left = this.budget
  }

  async route(e: Envelope): Promise<void> {
    const d = this.deps
    if (!d.hasApi(e.to)) {
      d.nudgeTerminal(e.to, e.from, e.subject)
      return
    }
    if (this.left <= 0) {
      d.note(e.to, `Automatic messages paused after ${this.budget} steps (to protect your credits). Send a message to continue.`)
      return
    }
    this.left--
    const reply = await d.chat(e.to, `Mail from ${e.from}: ${e.subject}\n\n${e.body ?? ''}`.trim())
    // Workers answer whoever asked. A boss answers the person instead, so two agents never ping-pong.
    if (reply && e.from !== 'you' && !d.isBoss(e.to)) d.deliver(e.to, e.from, `Re: ${e.subject}`, reply)
  }
}
