<div align="center">

# 🐾 Purrfice

**An office of AI agents, played by tiny pixel-art characters.**

Run Claude Code, Codex, Gemini CLI, any shell command, or Claude API agents side by side.
Watch them work at their desks, let them mail each other, and put a boss in charge.

![Electron](https://img.shields.io/badge/Electron-33-47848f?logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript&logoColor=white)
![Pixi.js](https://img.shields.io/badge/Pixi.js-8-e72264)
![xterm.js](https://img.shields.io/badge/xterm.js-5-black)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)

</div>

<!-- Add a screenshot or GIF here: ![Purrfice](docs/screenshot.png) -->

---

## Table of contents

- [What is Purrfice?](#what-is-purrfice)
- [Features](#features)
- [Quick start](#quick-start)
- [Using the app](#using-the-app)
- [Agent types](#agent-types)
- [What the characters are doing](#what-the-characters-are-doing)
- [The hive: mail between agents](#the-hive-mail-between-agents)
- [The boss agent](#the-boss-agent)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Customizing characters and the office](#customizing-characters-and-the-office)
- [Configuration reference](#configuration-reference)
- [Security and privacy](#security-and-privacy)
- [Troubleshooting](#troubleshooting)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)
- [Credits](#credits)

---

## What is Purrfice?

Purrfice is a desktop app that turns a group of AI agents into a small, living office.

Every agent you "hire" gets a pixel-art character, a desk, and its own panel. The character reacts to what the
agent is doing: typing while it produces output, raising a question mark when it asks for approval, falling asleep
when it goes quiet, celebrating when it finishes, and looking hurt when it fails. At a glance you can see which of
your agents are busy, which are waiting for you, and which are idle.

Beyond the visuals, Purrfice is a lightweight coordination layer. Agents can send each other messages through a
plain-folder mailbox, and a **boss** agent can look at the team and hand out tasks.

Purrfice is inspired by [munder-difflin](https://github.com/HarnessMD/munder-difflin).

## Features

- **Real terminals.** Each terminal agent runs in a real pseudo-terminal (`node-pty`) and is rendered with
  `xterm.js`. Run `claude`, `codex`, `gemini`, a build script, or an empty shell.
- **Claude API agents.** Chat with Claude models directly through the Messages API, with streaming replies, a stop
  button, and a live token counter per agent.
- **A boss that delegates.** A boss agent can list the team and send one task per message to the right agent, then
  summarize the results for you.
- **Agent-to-agent mail.** A file-based "hive" lets any agent, including terminal agents, message any other agent
  by writing a small JSON file. Envelopes fly between the characters when mail is delivered.
- **Live status at a glance.** Output heuristics detect working, asking, idle, finished, and crashed states and show
  them as character animations and speech bubbles.
- **Credit protection.** Automatic agent-to-agent conversations run on a step budget that only refills when *you*
  act, so two agents can never loop forever and drain your credits.
- **Encrypted API key.** Your Anthropic key is stored with the operating system's secure storage and never shown
  again after saving.
- **Swappable characters.** Five character sheets ship with the app. Adding another one takes a PNG and a few lines of
  JSON.

## Quick start

### Requirements

| Tool | Version |
| --- | --- |
| Node.js | 20 or newer |
| npm | 10 or newer |
| Git | any recent version |

Purrfice uses the prebuilt [`@lydell/node-pty`](https://github.com/lydell/node-pty) binaries, so on common
platforms no C++ compiler is needed. If installation does try to compile, see [Troubleshooting](#troubleshooting).

### Install and run

```bash
git clone https://github.com/Bink1n/Binkin.git purrfice
cd purrfice
npm install
npm run dev
```

The first start opens the Purrfice window with an empty office.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app with hot reload for the interface. |
| `npm run build` | Builds the main, preload, and renderer bundles into `out/`. |
| `npm run typecheck` | Runs the TypeScript compiler without emitting files. |

## Using the app

### Hiring an agent

Use the bar at the top of the window:

| Control | Purpose |
| --- | --- |
| **Name** | Display name and mailbox name. Lower-cased, and made unique automatically (`dev`, `dev-2`, ...). |
| **Type** | `Terminal agent`, `Claude (API)`, or `Boss (Claude, delegates)`. |
| **Model** | Claude model for API agents and bosses (hidden for terminal agents). |
| **Command / Role** | Terminal agent: the command to run (empty opens a plain shell). API agent: its role or instructions. |
| **Character** | Which character sheet to use. |
| **Hire** | Creates the agent, its character, and its panel. |
| **API key** | Saves, replaces, or removes your Anthropic API key. |

### Talking to an agent

1. Click a character (or its panel) to select it. The selected character gets a highlight ring and its panel opens on
   the right.
2. Type in the bar at the bottom and press **Enter**.
   - Terminal agent: the text is typed into its terminal, followed by Enter.
   - API agent: the text is sent as a chat message. Use **Stop** to interrupt a reply.
3. **Send as mail** delivers your text through the hive instead, as a message from `you`. The recipient gets a
   notification appropriate to its type (see [The hive](#the-hive-mail-between-agents)).

## Agent types

### Terminal agents

A terminal agent is a normal shell process attached to a pseudo-terminal.

- With a **command**, the shell runs it and exits when the command exits
  (`powershell -Command` on Windows, `$SHELL -lc` elsewhere).
- With **no command**, you get an interactive login shell.
- The working directory is your home folder.
- State is inferred from the terminal output (see [below](#what-the-characters-are-doing)).

Because these are ordinary processes, they have the same permissions as your user account. Treat the commands you run
here like commands you would type in any terminal.

### Claude (API) agents

An API agent talks to Claude through the Anthropic Messages API instead of a terminal.

- Add your key once under **API key**. It is stored encrypted on your PC.
- Choose a model when hiring. The default is the cheapest one.
- The **Role** field becomes part of the agent's system prompt.
- Replies stream into the chat panel as they are generated. **Stop** aborts the current reply and discards the
  unfinished turn.
- The panel footer shows the tokens used by that agent so far.

Models offered in the interface:

| Model | Notes |
| --- | --- |
| `claude-haiku-5-5` | Default and cheapest. |
| `claude-sonnet-5-5` | Balanced. |
| `claude-opus-5-5` | Most capable, most expensive. |

> **Cost note.** API agents are billed per use on your Anthropic Console account. Purrfice keeps costs predictable with
> a capped conversation history (24 messages), a cap on each reply (1,500 tokens), and the step budget described
> below. It does not replace your own usage limits in the Console.

### Boss

A boss is a Claude API agent with two extra tools. See [The boss agent](#the-boss-agent).

## What the characters are doing

| Agent state | Character behavior | Bubble |
| --- | --- | --- |
| **working**: output is flowing, or an API reply is streaming | Sits at its desk and types | none |
| **asking**: the output looks like a question (`(y/n)`, "do you want to", "approve", "proceed?", "press enter") | Sits at its desk, waiting | `?` |
| **idle**: no output for 2.5 seconds | Falls asleep at its desk | `z` |
| **done**: the command exited with code 0, or an API reply finished | Celebrates | `✓` |
| **crashed**: the command exited with an error, or an API request failed | Looks hurt | `!` |

Details worth knowing:

- Every agent keeps **one desk** for its whole life. There are 12 desks. If more than 12 agents are hired, the extra
  ones stand in the aisles, which have 12 more spots.
- New hires walk in through the door at the bottom of the office and take the first free desk.
- For API agents, the finished celebration lasts about 4 seconds and the error state about 5 seconds, then they go back
  to idle. For terminal agents, `done` and `crashed` stay as they are, because the process has ended.
- State detection for terminals is a heuristic based on output timing and text patterns. It is useful, but it is not
  perfect. See [Known limitations](#known-limitations).

## The hive: mail between agents

The hive is a folder of plain files. Any program that can write a JSON file can send mail, which is why even a
terminal agent running `claude` or a shell script can take part.

### Folder layout

Each agent gets a mailbox under Electron's `userData` folder (for example `%APPDATA%\purrfice` on Windows):

```text
<userData>/hive/agents/<name>/
├── README-HIVE.md   instructions for the agent
├── inbox/           messages for the agent
└── outbox/          messages the agent wants to send
```

### Sending mail

An agent sends a message by writing a `.json` file into its own `outbox/`:

```json
{
  "to": "reviewer",
  "subject": "Please review the login change",
  "body": "The patch is on branch feature/login. Focus on session handling."
}
```

Purrfice watches every outbox. When a file appears, it is validated, moved into the recipient's `inbox/` as
`<timestamp>-<sender>.json`, and an envelope animation flies between the two characters. The delivered file looks like:

```json
{
  "from": "dev",
  "to": "reviewer",
  "subject": "Please review the login change",
  "body": "The patch is on branch feature/login. Focus on session handling.",
  "at": "2026-12-01T09:30:00.000Z"
}
```

If the recipient does not exist, the message is not delivered.

### Environment variables for terminal agents

Every terminal agent starts with these variables, so scripts and prompts can find the mailbox:

| Variable | Value |
| --- | --- |
| `PURRFICE_AGENT` | The agent's name. |
| `PURRFICE_INBOX` | Absolute path to its inbox folder. |
| `PURRFICE_OUTBOX` | Absolute path to its outbox folder. |
| `PURRFICE_GUIDE` | Path to its `README-HIVE.md`. Tell your agent to read this file first. |

### What happens when mail arrives

| Recipient | Result |
| --- | --- |
| **Terminal agent** | A one-line notice is typed into its terminal: `[purrfice] New mail from <sender>: "<subject>". Read it in <inbox>`. In a plain shell the line is prefixed with `#` so it is treated as a comment. |
| **Claude (API) agent** | The mail becomes a chat message (`Mail from <sender>: <subject>` plus the body). When the agent finishes, its answer is mailed back to the sender as `Re: <subject>`, unless the sender was you or the recipient is a boss. |

### Step budget

Every mail that wakes an API agent costs one step. The router allows **10 automatic steps**; after that it pauses
automatic messages and shows a note in the agent's panel. The budget refills whenever you send a message or mail
yourself. This guarantees that agents can collaborate without you, but never indefinitely.

## The boss agent

A boss coordinates the team instead of doing the work itself.

**Tools available to a boss**

| Tool | Description |
| --- | --- |
| `list_team` | Returns the other agents: name, kind, role, and current state. |
| `delegate` | Sends one task to one agent by mail. The agent's reply comes back later as a message starting with `Mail from <name>`. |

**Typical flow**

1. Hire a few workers (for example a terminal agent running `claude` named `dev`, and a Claude API agent named
   `reviewer` with a role).
2. Hire a boss and describe the goal in the chat: *"Have dev add input validation, then ask reviewer to check it."*
3. The boss calls `list_team`, delegates tasks, and tells you briefly who got what. Delegations appear as small grey
   notes in its panel, and envelopes fly across the office.
4. Replies arrive as mail. When the boss has what it needs, it answers you with a short summary.

**Guardrails**

- A boss never delegates to itself.
- A boss answers *you*, not the workers, so two agents cannot ping-pong.
- A boss may call tools at most **6 times in a row** per message before it must answer.
- The shared step budget (above) bounds all automatic activity.

## Architecture

```mermaid
flowchart LR
  subgraph Renderer["Renderer (Chromium)"]
    UI["Office scene (Pixi.js)"]
    TERM["Terminals (xterm.js)"]
    CHAT["Chat panels"]
  end
  subgraph Main["Main process (Node.js)"]
    SM["SessionManager<br/>node-pty shells"]
    API["ApiAgents<br/>Anthropic Messages API"]
    HIVE["Hive<br/>file mailboxes"]
    ROUTER["Router<br/>step budget"]
    KEY["Keystore<br/>OS-encrypted key"]
  end
  Renderer <-- "IPC via preload bridge" --> Main
  SM --> HIVE
  API --> HIVE
  HIVE --> ROUTER
  ROUTER --> SM
  ROUTER --> API
  KEY --> API
```

| Layer | Responsibility |
| --- | --- |
| **Renderer** | Draws the office, animates characters, hosts terminals and chat panels. It has no direct access to Node.js; it talks to the main process through a typed bridge (`window.api`). |
| **Preload** | Exposes the typed `PurrficeApi` interface to the renderer with `contextBridge`. |
| **Main** | Owns processes, files, the network, and secrets. Spawns shells, calls the API, watches mailboxes, and routes mail. |
| **Shared** | Type definitions used by both sides (`src/shared/types.ts`). |

## Project structure

```text
purrfice/
├── src/
│   ├── main/
│   │   ├── index.ts        window, IPC handlers, wiring between the modules
│   │   ├── sessions.ts     terminal agents (node-pty) and state detection
│   │   ├── apiAgents.ts    Claude API agents, streaming, boss tools
│   │   ├── hive.ts         file mailboxes and delivery
│   │   ├── router.ts       what happens when mail arrives; step budget
│   │   └── keystore.ts     encrypted API key storage
│   ├── preload/
│   │   └── index.ts        contextBridge API exposed to the renderer
│   ├── renderer/
│   │   ├── index.html      layout and styles
│   │   ├── public/
│   │   │   ├── office.jpg  office background
│   │   │   └── cats/       character sheets and animations.json
│   │   └── src/
│   │       ├── main.ts     UI logic: hiring, panels, chat, terminals
│   │       ├── office.ts   Pixi scene, agent behavior, envelopes
│   │       ├── cat.ts      character sprite, animation, effects
│   │       └── nav.ts      walkable map and path finding
│   └── shared/
│       └── types.ts        shared TypeScript types
├── electron.vite.config.ts
├── tsconfig.json
└── package.json
```

## Customizing characters and the office

### Character sheets

Each character is one PNG sprite sheet with a transparent background:

- Frame size: **192 × 192 px**
- Layout: **6 columns × 4 rows** (1152 × 768 px)
- Files live in `src/renderer/public/cats/`

`animations.json` maps animation names to cells on the sheet. Cells are `[row, column]` pairs, in play order.

```jsonc
{
  "frameSize": 192,
  "scale": 0.85,              // draw size relative to the frame
  "sideFacing": "left",       // which way the side-view frames look
  "cats":     { "person2": "./cats/person2.png" },
  "layoutOf": { "person2": "front" },
  "layouts": {
    "front": {
      "work":  { "cells": [[2, 5]], "fps": 1, "effect": "type" },
      "sleep": { "cells": [[3, 4]], "fps": 1, "effect": "breathe" }
    }
  }
}
```

Two layouts ship with the app:

| Layout | Used by | Description |
| --- | --- | --- |
| `directional` | `person` | Front, back, and side views for walking in every direction. |
| `front` | `person2` to `person5` | Front-facing sheets. Walking uses front and side frames, and vertical walking reuses front frames with a bounce. |

**Animations** the engine looks for: `idle`, `walkDown`, `walkUp`, `walkSide`, `work`, `chill`, `ask`, `happy`,
`dance`, `sleep`, `surprised`, `hurt`, `cry`. A missing animation falls back to `idle`.

**Effects** are movements applied in code, so they need no extra art: `breathe`, `shake`, `hurt`, `bounce`, `type`.

### Adding a character

1. Draw or generate a sheet that follows an existing layout (or define a new layout) and export it as a transparent PNG.
2. Copy it to `src/renderer/public/cats/`.
3. Register it in `animations.json`: add it under `cats` and under `layoutOf`.
4. Add an `<option>` for it to the `Character` select in `src/renderer/index.html`.

If a sheet fails to load, the character is drawn as a simple placeholder so the app keeps working.

### The office map

The office is a single background image (`office.jpg`, 2576 × 1438) with a hand-placed walking graph in
`src/renderer/src/nav.ts`:

- 12 desks in 3 columns and 4 rows (`seat1` to `seat12`)
- Aisle nodes and standing spots for overflow (`fA0L`, `fB1R`, ...)
- One door at the bottom center, where new agents enter

Characters walk only along the graph's edges, so they stay on open floor. If you replace `office.jpg`, update the node
coordinates in `nav.ts` to match the new art.

## Configuration reference

Most behavior is controlled by constants near the top of each file:

| Setting | File | Default | Meaning |
| --- | --- | --- | --- |
| `IDLE_AFTER_MS` | `src/main/sessions.ts` | `2500` | Silence before a terminal agent counts as idle. |
| `ASK` | `src/main/sessions.ts` | regex | Output patterns that count as "asking". |
| `MODELS` | `src/main/apiAgents.ts` | Haiku, Sonnet, Opus 5.5 | Models offered in the UI. Update if names change. |
| `MAX_HISTORY` | `src/main/apiAgents.ts` | `24` | Messages kept per API agent. |
| `MAX_TOKENS` | `src/main/apiAgents.ts` | `1500` | Cap on one reply. |
| `MAX_ROUNDS` | `src/main/apiAgents.ts` | `6` | Tool rounds a boss may use in one turn. |
| `DONE_FOR_MS` | `src/main/apiAgents.ts` | `4000` | How long an API agent celebrates. |
| `budget` | `src/main/router.ts` | `10` | Automatic steps before pausing. |

Environment variable:

| Variable | Purpose |
| --- | --- |
| `PURRFICE_API_URL` | Overrides the Messages API endpoint (default `https://api.anthropic.com/v1/messages`). Useful for a proxy or a test server. |

When you add a model to `MODELS`, also add it to the `Model` select in `src/renderer/index.html`.

## Security and privacy

- **API key.** Stored in a file inside `userData`, encrypted with Electron's `safeStorage` (Windows DPAPI, macOS
  Keychain, or the Linux secret service). Keys must start with `sk-ant-`. If the machine cannot encrypt, the key is
  rejected instead of being saved in plain text. After you save it, the key is used only in the main process and is never sent back to the
  renderer.
- **Network.** The only outbound requests are the Anthropic API calls made by Claude API agents. Terminal agents make
  whatever requests the programs you run make.
- **Process isolation.** The renderer has no Node.js access. It reaches the system only through the small, typed
  preload API.
- **Terminal agents run as you.** They can read, write, and delete anything your account can. Review the commands you
  start, and be careful with tools that run commands automatically.
- **Mail contents.** Mail is plain text on your disk under `userData`. Do not put secrets in messages.
- **Cleanup.** All shells are killed when the app quits.

## Troubleshooting

<details>
<summary><b><code>npm install</code> fails while building <code>node-pty</code></b></summary>

Purrfice uses prebuilt binaries, so this normally does not happen. If it does, install a toolchain:
**Windows**: Visual Studio Build Tools with the "Desktop development with C++" workload.
**macOS**: `xcode-select --install`.
**Linux**: `build-essential` and `python3`.
Then run `npm install` again.
</details>

<details>
<summary><b>"No API key saved yet" or "The API rejected your key (401)"</b></summary>

Open **API key**, paste a valid key that starts with `sk-ant-`, and save. If saving fails, the key format is wrong or
this system cannot provide secure storage.
</details>

<details>
<summary><b>An API agent shows a model error (404 or similar)</b></summary>

Model names change over time. Update the `MODELS` array in `src/main/apiAgents.ts` and the `Model` select in
`src/renderer/index.html` to names your account can use.
</details>

<details>
<summary><b>"Automatic messages paused after 10 steps"</b></summary>

This is the credit-protection budget working as intended. Send any message to an agent, or use **Send as mail**, and
the budget refills.
</details>

<details>
<summary><b>The character looks wrong or is a plain placeholder</b></summary>

The sprite sheet could not be loaded or does not match its layout. Check that the file exists in
`src/renderer/public/cats/`, that its name matches `animations.json`, and open DevTools (**Ctrl+Shift+I**) to see the
console message.
</details>

<details>
<summary><b>Git shows many modified files after editing on Windows</b></summary>

This is line-ending noise (CRLF vs LF). The repository includes a `.gitattributes` file that normalizes line endings,
which makes those phantom changes disappear.
</details>

## Known limitations

- **State detection is heuristic.** A terminal agent that thinks silently for several seconds can look "idle", and a
  prompt that does not match the patterns will not show a question mark.
- **Sessions are not persisted.** Closing the app ends all agents. Layout and desk assignment are not saved.
- **12 desks.** Agents beyond the twelfth stand in the aisles.
- **One window, one office.** There is no multi-window or remote mode.
- **No automated tests yet.** `npm run typecheck` is the current safety net.
- **Packaging is not configured.** `electron-builder` is installed, but installers are not set up yet.

## Roadmap

- [x] Terminal agents with live state
- [x] Agent-to-agent mail (the hive)
- [x] Claude API agents with streaming and token counter
- [x] Boss agent with delegation and a step budget
- [ ] Agent memory that lasts between sessions
- [ ] Task board and an approvals queue
- [ ] Git worktree per agent
- [ ] Better state detection (Claude Code hooks instead of output heuristics)
- [ ] Saving the office layout and resuming sessions
- [ ] Installers for Windows, macOS, and Linux
- [ ] Automated tests

## Credits

- Inspired by [munder-difflin](https://github.com/HarnessMD/munder-difflin).
- Built with [Electron](https://www.electronjs.org/), [electron-vite](https://electron-vite.org/),
  [Pixi.js](https://pixijs.com/), [xterm.js](https://xtermjs.org/), and
  [@lydell/node-pty](https://github.com/lydell/node-pty).
- The character sheets and office background are AI-generated pixel art.
- Third-party art packs with restrictive licenses (for example ToffeeCraft's Cat Pack) must **not** be committed. The
  `.gitignore` already excludes `src/renderer/public/cats/toffeecraft/`.
#   B i n k i n _ A g e n t  
 