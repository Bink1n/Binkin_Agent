import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Office } from './office'
import type { AgentState } from '../../shared/types'

interface Seat { name: string; state: AgentState; term: Terminal; fit: FitAddon; el: HTMLDivElement }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const seats = new Map<string, Seat>()
const office = new Office()
let selected: string | null = null

function select(id: string | null) {
  selected = id
  office.select(id)
  seats.forEach((s, sid) => s.el.classList.toggle('active', sid === id))
  const s = id ? seats.get(id) : null
  $('who').textContent = s ? `${s.name} is ${s.state}` : 'Hire someone to start'
  if (s) requestAnimationFrame(() => fitSeat(id!))
}

function fitSeat(id: string) {
  const s = seats.get(id)
  if (!s) return
  s.fit.fit()
  window.api.resize(id, s.term.cols, s.term.rows)
}

async function hire() {
  const name = $<HTMLInputElement>('name').value || `agent-${seats.size + 1}`
  const command = $<HTMLInputElement>('command').value.trim()
  const color = $<HTMLSelectElement>('color').value
  const info = await window.api.spawn({ name, command, color })

  const el = document.createElement('div')
  el.className = 'term'
  $('terms').appendChild(el)
  const term = new Terminal({ fontSize: 13, cursorBlink: true, theme: { background: '#0e1720' } })
  const fit = new FitAddon()
  term.loadAddon(fit)
  term.open(el)
  term.onData((d) => window.api.write(info.id, d))
  seats.set(info.id, { name: info.name, state: info.state, term, fit, el })

  office.addAgent(info.id, info.name, info.color)
  select(info.id)
  $<HTMLInputElement>('name').value = ''
}

async function init() {
  await office.init($('office'))
  office.onSelect = select

  window.api.onData((id, data) => seats.get(id)?.term.write(data))
  window.api.onState((id, state) => {
    const s = seats.get(id)
    if (!s) return
    s.state = state
    office.setState(id, state)
    if (id === selected) select(id)
  })
  window.api.onExit((id, code) => seats.get(id)?.term.write(`\r\n[exited with code ${code}]\r\n`))
  window.api.onEnvelope((e) => office.envelope(e.from, e.to))

  $('hire').addEventListener('click', hire)
  $<HTMLInputElement>('say').addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || !selected) return
    const input = ev.target as HTMLInputElement
    window.api.write(selected, `${input.value}\r`)
    input.value = ''
  })
  $('mail').addEventListener('click', async () => {
    const input = $<HTMLInputElement>('say')
    if (!selected || !input.value) return
    await window.api.send(selected, 'Message from you', input.value)
    input.value = ''
  })
  new ResizeObserver(() => selected && fitSeat(selected)).observe($('terms'))
  select(null)
}

void init()
