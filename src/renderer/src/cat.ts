import { AnimatedSprite, Container, Graphics, Rectangle, Text, Texture } from 'pixi.js'
import type { NavPoint } from './nav'

export type Anim = 'idle' | 'walkDown' | 'walkUp' | 'walkSide' | 'work' | 'ask' | 'sleep' | 'happy' | 'dance' | 'surprised' | 'hurt' | 'cry' | 'chill'
type Effect = 'breathe' | 'shake' | 'hurt' | 'bounce' | 'type'

interface AnimDef { cells: [number, number][]; fps: number; loop?: boolean; effect?: Effect }
type AnimMap = Record<string, AnimDef>
interface Atlas {
  frameSize: number
  scale?: number
  sideFacing?: 'left' | 'right'
  cats: Record<string, string> // character -> sprite sheet
  layouts: Record<string, AnimMap> // layout name -> which cells each animation uses
  layoutOf: Record<string, string> // character -> layout name (default: the first layout)
}

const FALLBACK_TINT = 0xc9a27a

let atlas: Atlas | null = null
const sheets = new Map<string, Texture | null>()
const frameCache = new Map<string, Texture[] | null>()

/** The animation definition for this character's sheet layout (falls back to idle). */
function defFor(color: string, anim: Anim): AnimDef | undefined {
  const names = Object.keys(atlas?.layouts ?? {})
  const map = atlas?.layouts[atlas?.layoutOf[color] ?? names[0]]
  return map?.[anim] ?? map?.idle
}

export async function loadAtlas() {
  atlas = await (await fetch('./cats/animations.json')).json()
}

async function sheetFor(color: string): Promise<Texture | null> {
  if (sheets.has(color)) return sheets.get(color)!
  let tex: Texture | null = null
  try {
    // Unknown colours fall back to the first sheet in the atlas.
    const path = atlas?.cats[color] ?? Object.values(atlas?.cats ?? {})[0]
    if (path) {
      // Load through a plain <img> instead of Pixi's Assets pipeline: fewer moving parts.
      const img = new Image()
      img.src = new URL(path, document.baseURI).href
      await img.decode()
      tex = Texture.from(img)
      tex.source.scaleMode = 'nearest'
    }
  } catch (err) {
    console.error('[purrfice] could not load sprite sheet for', color, err)
    tex = null // the cat is drawn as a placeholder instead
  }
  sheets.set(color, tex)
  return tex
}

async function framesFor(color: string, anim: Anim): Promise<Texture[] | null> {
  const key = `${color}:${anim}`
  if (frameCache.has(key)) return frameCache.get(key)!
  const sheet = await sheetFor(color)
  let list: Texture[] | null = null
  const def = defFor(color, anim)
  if (sheet && atlas && def) {
    const s = atlas.frameSize
    list = def.cells.map(([row, col]) =>
      new Texture({ source: sheet.source, frame: new Rectangle(col * s, row * s, s, s) })
    )
  }
  frameCache.set(key, list)
  return list
}

export class Cat extends Container {
  private body = new Container()
  private sprite: AnimatedSprite | null = null
  private fallback: Graphics | null = null
  private nameTag: Text
  private bubble: Text
  private ring = new Graphics()
  private current: Anim | null = null
  private effect: Effect | undefined
  private queue: NavPoint[] = []
  private then: Anim = 'idle'
  at = 'door' // last nav node this pet reached
  private clock = 0
  private fade = 1 // 0..1, used to fade in after walking through a door
  readonly speed = 340 // image pixels per second

  constructor(readonly id: string, readonly color: string, name: string) {
    super()
    this.ring.ellipse(0, 0, 90, 20).stroke({ width: 5, color: 0x7fe0c3 })
    this.ring.visible = false
    this.nameTag = new Text({
      text: name,
      style: { fontSize: 30, fill: 0xe8eef2, stroke: { color: 0x14202b, width: 6 } }
    })
    this.nameTag.anchor.set(0.5, 1)
    this.nameTag.y = -182
    this.bubble = new Text({ text: '', style: { fontSize: 46, fill: 0xffcf6b, stroke: { color: 0x14202b, width: 7 } } })
    this.bubble.anchor.set(0.5, 1)
    this.bubble.y = -218
    this.addChild(this.ring, this.body, this.nameTag, this.bubble)
    this.eventMode = 'static'
    this.cursor = 'pointer'
    this.hitArea = new Rectangle(-90, -182, 180, 200)
  }

  setSelected(on: boolean) {
    this.ring.visible = on
    this.nameTag.style.fill = on ? 0x7fe0c3 : 0xe8eef2
  }

  setBubble(text: string) { this.bubble.text = text }

  /** Walk the given route, then play `then` when the last point is reached. */
  walk(route: NavPoint[], then: Anim) {
    this.queue = [...route]
    this.then = then
    if (!this.queue.length) void this.play(then)
  }

  async play(anim: Anim) {
    if (anim === this.current) return
    this.current = anim
    const frames = await framesFor(this.color, anim)
    if (this.current !== anim) return // a newer animation was requested meanwhile
    if (frames && atlas) {
      this.fallback?.removeFromParent()
      this.fallback = null
      if (!this.sprite) {
        this.sprite = new AnimatedSprite(frames)
        this.sprite.anchor.set(0.5, 1)
        this.sprite.scale.set(atlas.scale ?? 1)
        this.body.addChild(this.sprite)
      } else {
        this.sprite.textures = frames
      }
      const def = defFor(this.color, anim)!
      this.effect = def.effect
      this.sprite.animationSpeed = def.fps / 60 // ticker runs at 60 fps
      this.sprite.loop = def.loop ?? true
      this.sprite.gotoAndPlay(0)
    } else if (!this.fallback) {
      this.fallback = this.drawPlaceholder()
      this.body.addChild(this.fallback)
    }
  }

  /** Called every frame with delta seconds. */
  update(dt: number) {
    this.clock += dt
    if (this.queue.length) {
      const t = this.queue[0]
      const dx = t.x - this.x
      const dy = t.y - this.y
      const dist = Math.hypot(dx, dy)
      const step = this.speed * dt
      if (dist <= step) {
        this.position.set(t.x, t.y)
        this.at = t.name
        this.queue.shift()
        if (!this.queue.length) { this.body.scale.x = 1; void this.play(this.then) }
      } else {
        this.x += (dx / dist) * step
        this.y += (dy / dist) * step
        if (Math.abs(dx) >= Math.abs(dy)) {
          const nativeLeft = (atlas?.sideFacing ?? 'right') === 'left'
          this.body.scale.x = (dx < 0) === nativeLeft ? 1 : -1
          void this.play('walkSide')
        } else {
          this.body.scale.x = 1
          void this.play(dy < 0 ? 'walkUp' : 'walkDown')
        }
      }
    }
    if (this.fade < 1) this.fade = Math.min(1, this.fade + dt * 3)
    this.alpha = this.fade
    this.applyEffect()
    if (this.fallback) this.animatePlaceholder()
  }

  private applyEffect() {
    this.body.x = 0
    this.body.y = 0
    this.body.scale.y = 1
    if (this.sprite) this.sprite.tint = 0xffffff
    if (this.effect === 'breathe') this.body.scale.y = 1 + Math.sin(this.clock * 2) * 0.02
    else if (this.effect === 'shake') this.body.x = Math.sin(this.clock * 40) * 3
    else if (this.effect === 'bounce') this.body.y = -Math.abs(Math.sin(this.clock * 9)) * 7
    else if (this.effect === 'type') this.body.y = Math.sin(this.clock * 16) * 1.5
    else if (this.effect === 'hurt') {
      this.body.x = Math.sin(this.clock * 40) * 4
      if (this.sprite) this.sprite.tint = 0xff8a8a
    }
  }

  private drawPlaceholder(): Graphics {
    const g = new Graphics()
    g.ellipse(0, -34, 40, 30).fill(FALLBACK_TINT)
    g.poly([-30, -56, -20, -90, -6, -58]).fill(FALLBACK_TINT)
    g.poly([30, -56, 20, -90, 6, -58]).fill(FALLBACK_TINT)
    g.circle(-14, -48, 4).fill(0x14202b)
    g.circle(14, -48, 4).fill(0x14202b)
    g.scale.set(atlas?.scale ?? 1.35)
    return g
  }

  private animatePlaceholder() {
    const g = this.fallback!
    const u = atlas?.scale ?? 1.35
    g.y = 0
    g.scale.y = u
    if (this.current?.startsWith('walk')) g.y = -Math.abs(Math.sin(this.clock * 12)) * 14
    else if (this.current === 'sleep') g.scale.y = u * (0.7 + Math.sin(this.clock * 2) * 0.03)
    else if (this.current === 'dance' || this.current === 'happy') g.y = -Math.abs(Math.sin(this.clock * 8)) * 20
  }
}
