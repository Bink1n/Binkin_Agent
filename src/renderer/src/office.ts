import 'pixi.js/unsafe-eval'
import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js'
import { Cat, loadAtlas, type Anim } from './cat'
import { FLOOR, OFFICE_H, SEATS, WORLD, point, route } from './nav'
import type { AgentState } from '../../shared/types'

// What each state looks like at a desk, and when standing in the aisle (no desk free).
const BEHAVIOR: Record<AgentState, { seat: Anim; floor: Anim; bubble: string }> = {
  working: { seat: 'work',  floor: 'idle', bubble: '' },
  asking:  { seat: 'ask',   floor: 'idle', bubble: '?' },
  idle:    { seat: 'sleep', floor: 'idle', bubble: 'z' },
  done:    { seat: 'happy', floor: 'idle', bubble: '\u2713' },
  crashed: { seat: 'hurt',  floor: 'hurt', bubble: '!' }
}

// Every agent keeps one desk: a real desk first, then a standing spot.
const POOL = [...SEATS, ...FLOOR]

export class Office {
  private app = new Application()
  private world = new Container() // everything is placed in office.jpg pixel coordinates
  private actors = new Container()
  private fx = new Container()
  private order: string[] = []
  private cats = new Map<string, Cat>()
  private states = new Map<string, AgentState>()
  private claims = new Map<string, string>() // agent -> desk (or standing spot) it keeps
  onSelect: (id: string) => void = () => {}

  async init(host: HTMLElement) {
    await loadAtlas()
    await this.app.init({ resizeTo: host, background: 0x1c1420, antialias: false, roundPixels: true })
    host.appendChild(this.app.canvas)

    try {
      const img = new Image()
      img.src = new URL('./office.jpg', document.baseURI).href
      await img.decode()
      this.world.addChild(new Sprite(Texture.from(img)))
    } catch (err) {
      console.error('[purrfice] could not load office.jpg', err)
      const g = new Graphics().rect(0, 0, WORLD.width, OFFICE_H).fill(0x7a4a32)
      this.world.addChild(g)
    }

    this.world.addChild(this.actors, this.fx)
    this.app.stage.addChild(this.world)
    this.app.ticker.add((t) => {
      const dt = t.deltaMS / 1000
      this.cats.forEach((c) => c.update(dt))
      this.actors.children.sort((a, b) => a.y - b.y) // lower on screen = in front
    })
    this.app.renderer.on('resize', () => this.fit())
    this.fit()
  }

  /** Scale the map to fit the panel and centre it. */
  private fit() {
    const { width, height } = this.app.screen
    const s = Math.min(width / WORLD.width, height / WORLD.height)
    this.world.scale.set(s)
    this.world.position.set((width - WORLD.width * s) / 2, (height - WORLD.height * s) / 2)
  }

  addAgent(id: string, name: string, color: string) {
    const cat = new Cat(id, color, name)
    cat.on('pointertap', () => this.onSelect(id))
    const entry = point('door')
    cat.position.set(entry.x, entry.y)
    cat.at = 'door'
    this.cats.set(id, cat)
    this.order.push(id)
    this.actors.addChild(cat)
    void cat.play('idle')
    this.setState(id, 'idle')
  }

  /** Keeps the desk the agent already has, or takes the first free one. */
  private claim(id: string): string {
    const mine = this.claims.get(id)
    if (mine) return mine
    const taken = new Set(this.claims.values())
    const spot = POOL.find((n) => !taken.has(n)) ?? POOL[0]
    this.claims.set(id, spot)
    return spot
  }

  setState(id: string, state: AgentState) {
    this.states.set(id, state)
    const cat = this.cats.get(id)
    if (!cat) return
    cat.setBubble(BEHAVIOR[state].bubble)
    this.goDesk(id) // every state happens at the agent's own desk
  }

  private goDesk(id: string) {
    const cat = this.cats.get(id)!
    const b = BEHAVIOR[this.states.get(id) ?? 'idle']
    const dest = this.claim(id)
    cat.walk(route(cat.at, dest), SEATS.includes(dest) ? b.seat : b.floor)
  }

  select(id: string | null) {
    this.cats.forEach((c, cid) => c.setSelected(cid === id))
  }

  /** An envelope flies between two pets. "you" starts at the top-left of the office. */
  envelope(from: string, to: string) {
    const spot = (id: string) => {
      const c = this.cats.get(id)
      return c ? { x: c.x, y: c.y - 150 } : { x: 160, y: 160 }
    }
    const a = spot(from)
    const b = spot(to)
    const env = new Graphics()
    env.roundRect(-34, -22, 68, 44, 5).fill(0xffcf6b)
    env.poly([-34, -22, 0, 8, 34, -22]).stroke({ width: 5, color: 0x14202b })
    this.fx.addChild(env)
    let t = 0
    const tick = (ticker: { deltaMS: number }) => {
      t += ticker.deltaMS / 1100
      const k = Math.min(t, 1)
      env.position.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k - Math.sin(k * Math.PI) * 160)
      if (k >= 1) {
        this.app.ticker.remove(tick)
        env.destroy()
      }
    }
    this.app.ticker.add(tick)
  }
}
