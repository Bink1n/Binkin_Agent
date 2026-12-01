import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Office } from './office'
import type { AgentKind, AgentState, Usage } from '../../shared/types'

interface Seat {
  name: string
  state: AgentState
  kind: AgentKind
  el: HTMLDivElement
  // terminal agents
  term?: Terminal
  fit?: FitAddon
  // Claude (API) agents
  log?: HTMLDivElement
  usageEl?: HTMLDivElement
  bot?: HTMLDivElement | null // the reply bubble currently being streamed
  busy?: boolean
  tokensIn?: number
  tokensOut?: number
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const seats = new Map<string, Seat>()
const office = new Office()
let selected: string | null = null

function select(id: string | null) {
  selected = id
  office.select(id)
  seats.forEach((s, sid) => s.el.classList.toggle('active', sid === id))
  const s = id ? seats.get(id) : null
  $('who').textContent = s ? `${s.name} is ${s.state}${s.kind === 'api' ? ' (Claude API)' : ''}` : 'Hire someone to start'
  $('stop').hidden = !(s && s.kind === 'api' && s.busy)
  $<HTMLInputElement>('say').placeholder =
    s?.kind === 'api' ? 'Message to Claude. Enter sends.' : 'Type to the selected agent. Enter sends to its terminal.'
  if (s && s.kind === 'terminal') requestAnimationFrame(() => fitSeat(id!))
}

function fitSeat(id: string) {
  const s = seats.get(id)
  if (!s?.term || !s.fit) return
  s.fit.fit()
  window.api.resize(id, s.term.cols, s.term.rows)
}

function addMsg(s: Seat, cls: 'you' | 'bot' | 'err' | 'sys', text: string): HTMLDivElement {
  const m = document.createElement('div')
  m.className = `msg ${cls}`
  m.textContent = text
  s.log!.appendChild(m)
  s.log!.scrollTop = s.log!.scrollHeight
  return m
}

function showUsage(s: Seat) {
  if (s.usageEl) s.usageEl.textContent = `Tokens used: ${s.tokensIn ?? 0} in, ${s.tokensOut ?? 0} out`
}

async function hire() {
  const name = $<HTMLInputElement>('name').value || `agent-${seats.size + 1}`
  const command = $<HTMLInputElement>('command').value.trim()
  const color = $<HTMLSelectElement>('color').value
  const choice = $<HTMLSelectElement>('kind').value
  const kind: AgentKind = choice === 'terminal' ? 'terminal' : 'api'
  const boss = choice === 'boss'
  const model = $<HTMLSelectElement>('model').value

  if (kind === 'api' && !(await window.api.keyStatus())) {
    void openKeyDialog('Add your Anthropic API key first.')
    return
  }
  const info = await window.api.spawn({ name, command, color, kind, model, boss })

  const el = document.createElement('div')
  el.className = 'term'
  $('terms').appendChild(el)

  if (kind === 'api') {
    const log = document.createElement('div')
    log.className = 'log'
    const usageEl = document.createElement('div')
    usageEl.className = 'usage'
    el.append(log, usageEl)
    const seat: Seat = { name: info.name, state: info.state, kind, el, log, usageEl, bot: null, busy: false, tokensIn: 0, tokensOut: 0 }
    seats.set(info.id, seat)
    addMsg(seat, 'sys', boss
      ? `Connected to ${model} as the boss. Hire some agents, then ask it to get something done. Type below and press Enter.`
      : `Connected to ${model}. Type below and press Enter.`)
    showUsage(seat)
  } else {
    const term = new Terminal({ fontSize: 13, cursorBlink: true, theme: { background: '#0e1720' } })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    term.onData((d) => window.api.write(info.id, d))
    seats.set(info.id, { name: info.name, state: info.state, kind, el, term, fit })
  }

  office.addAgent(info.id, info.name, info.color)
  select(info.id)
  $<HTMLInputElement>('name').value = ''
}

async function openKeyDialog(note = '') {
  const has = await window.api.keyStatus()
  $('keystatus').textContent = note || (has ? 'A key is saved on this PC (encrypted).' : 'No key saved yet.')
  $<HTMLInputElement>('keyinput').value = ''
  $<HTMLDialogElement>('keydlg').showModal()
}

function wireKeyDialog() {
  const dlg = $<HTMLDialogElement>('keydlg')
  $('keybtn').addEventListener('click', () => void openKeyDialog())
  $('keyclose').addEventListener('click', () => dlg.close())
  $('keysave').addEventListener('click', async () => {
    const ok = await window.api.setKey($<HTMLInputElement>('keyinput').value)
    if (ok) dlg.close()
    else $('keystatus').textContent = 'That does not look like an Anthropic key (it starts with sk-ant-), or this PC cannot encrypt it.'
  })
  $('keyclear').addEventListener('click', async () => {
    await window.api.clearKey()
    $('keystatus').textContent = 'Key removed.'
  })
}

function wireKindPicker() {
  const apply = () => {
    const api = $<HTMLSelectElement>('kind').value !== 'terminal'
    $('model').hidden = !api
    const cmd = $<HTMLInputElement>('command')
    cmd.placeholder = api ? 'Role / instructions (optional)' : 'Command (empty = shell)'
    if (api) cmd.removeAttribute('list')
    else cmd.setAttribute('list', 'presets')
  }
  $('kind').addEventListener('change', apply)
  apply()
}

async function init() {
  await office.init($('office'))
  office.onSelect = select

  window.api.onData((id, data) => seats.get(id)?.term?.write(data))
  window.api.onState((id, state) => {
    const s = seats.get(id)
    if (!s) return
    s.state = state
    office.setState(id, state)
    if (id === selected) select(id)
  })
  window.api.onExit((id, code) => seats.get(id)?.term?.write(`\r\n[exited with code ${code}]\r\n`))
  window.api.onEnvelope((e) => office.envelope(e.from, e.to))

  // Claude (API) chat
  window.api.onUser((id, text) => {
    const s = seats.get(id)
    if (!s?.log) return
    addMsg(s, 'you', text)
    s.bot = null
    s.busy = true
    if (id === selected) select(id)
  })
  window.api.onChunk((id, text) => {
    const s = seats.get(id)
    if (!s?.log) return
    if (!s.bot) s.bot = addMsg(s, 'bot', '')
    s.bot.textContent += text
    s.log.scrollTop = s.log.scrollHeight
  })
  window.api.onReply((id, usage: Usage) => {
    const s = seats.get(id)
    if (!s) return
    s.busy = false
    s.bot = null
    s.tokensIn = (s.tokensIn ?? 0) + usage.input
    s.tokensOut = (s.tokensOut ?? 0) + usage.output
    showUsage(s)
    if (id === selected) select(id)
  })
  window.api.onNote((id, text) => {
    const s = seats.get(id)
    if (s?.log) addMsg(s, 'sys', text)
  })
  window.api.onChatError((id, message) => {
    const s = seats.get(id)
    if (!s?.log) return
    addMsg(s, 'err', message)
    s.busy = false
    s.bot = null
    if (id === selected) select(id)
  })

  wireKeyDialog()
  wireKindPicker()
  $('hire').addEventListener('click', hire)
  $('stop').addEventListener('click', () => selected && window.api.stop(selected))
  $<HTMLInputElement>('say').addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || !selected) return
    const input = ev.target as HTMLInputElement
    const seat = seats.get(selected)
    if (!input.value || !seat) return
    if (seat.kind === 'api') {
      if (seat.busy) return
      window.api.chat(selected, input.value)
    } else {
      window.api.write(selected, `${input.value}\r`)
    }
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
