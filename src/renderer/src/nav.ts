/**
 * Walkable map of office.jpg (2576 x 1438). Coordinates are image pixels.
 * 12 desks in 3 columns x 4 rows. seatN = a desk chair. fN = a standing spot in an aisle.
 * Pets walk only along the edges, so they stay on open floor.
 */
export interface NavPoint { name: string; x: number; y: number }

export const OFFICE_H = 1438
/** The whole map: office.jpg. */
export const WORLD = { width: 2576, height: OFFICE_H }

const ROW_Y = [388, 700, 1010, 1320] // where the chair wheels touch the floor
const COL_X = [600, 1078, 1535] // chair centres
const AISLE_A = 840 // between desk columns 1 and 2
const AISLE_B = 1305 // between desk columns 2 and 3

const N: Record<string, [number, number]> = { door: [1295, 1405] }
const E: [string, string][] = []

ROW_Y.forEach((y, r) => {
  N[`A${r}`] = [AISLE_A, y]
  N[`B${r}`] = [AISLE_B, y]
  COL_X.forEach((x, c) => { N[`seat${r * 3 + c + 1}`] = [r === 0 && c === 0 ? 610 : x, y] })
  const s = (c: number) => `seat${r * 3 + c + 1}`
  E.push([s(0), `A${r}`], [`A${r}`, s(1)], [s(1), `B${r}`], [`B${r}`, s(2)])
})

// aisle spine and standing spots between desk rows
const floor: string[] = []
for (let r = 0; r < 3; r++) {
  const y = Math.round((ROW_Y[r] + ROW_Y[r + 1]) / 2)
  E.push([`A${r}`, `mA${r}`], [`mA${r}`, `A${r + 1}`], [`B${r}`, `mB${r}`], [`mB${r}`, `B${r + 1}`])
  N[`mA${r}`] = [AISLE_A, y]
  N[`mB${r}`] = [AISLE_B, y]
  const spots: [string, string, number][] = [
    [`fA${r}L`, `mA${r}`, AISLE_A - 70], [`fA${r}R`, `mA${r}`, AISLE_A + 65],
    [`fB${r}L`, `mB${r}`, AISLE_B - 55], [`fB${r}R`, `mB${r}`, AISLE_B + 60]
  ]
  for (const [name, hub, x] of spots) { N[name] = [x, y]; E.push([hub, name]); floor.push(name) }
}
E.push(['B3', 'door'])

/** Agents take desks in this order. */
export const SEATS = Array.from({ length: 12 }, (_, i) => `seat${i + 1}`)
/** Standing spots, used when every desk is taken. */
export const FLOOR = floor

const adj = new Map<string, string[]>()
function rebuild() {
  adj.clear()
  for (const [a, b] of E) {
    adj.set(a, [...(adj.get(a) ?? []), b])
    adj.set(b, [...(adj.get(b) ?? []), a])
  }
}
rebuild()

export function point(name: string): NavPoint {
  const [x, y] = N[name]
  return { name, x, y }
}

const dist = (a: string, b: string) => Math.hypot(N[a][0] - N[b][0], N[a][1] - N[b][1])

/** Shortest walk from one node to another, both included. */
export function route(from: string, to: string): NavPoint[] {
  const best = new Map<string, number>([[from, 0]])
  const prev = new Map<string, string>()
  const open = new Set<string>([from])
  while (open.size) {
    let cur = ''
    let curD = Infinity
    open.forEach((n) => { if (best.get(n)! < curD) { cur = n; curD = best.get(n)! } })
    open.delete(cur)
    if (cur === to) break
    for (const nb of adj.get(cur) ?? []) {
      const d = curD + dist(cur, nb)
      if (d < (best.get(nb) ?? Infinity)) { best.set(nb, d); prev.set(nb, cur); open.add(nb) }
    }
  }
  const out: string[] = [to]
  while (out[0] !== from && prev.has(out[0])) out.unshift(prev.get(out[0])!)
  return out.map((n) => point(n))
}
