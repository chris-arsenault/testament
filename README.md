# TESTAMENT

A surreal, browser-based 3D cathedral built with Three.js and TypeScript. Seven connected spaces reinterpret the Bible through impossible architecture, twelve cyborg witnesses, optional esoteric puzzles, a calico cat, and independently evolving sound and world phenomena.

[Play the published game](https://testament-exodus-protocol-carse.pilednacre1.chatgpt.site/)

## Run locally

With Node.js and pnpm installed:

```sh
pnpm install
pnpm build
pnpm test
pnpm dev
```

Open the printed address, normally `http://127.0.0.1:4173/`. Rebuild after editing TypeScript; the server serves `dist/` without a compilation watcher. The existing compiled build is also committed.

## Controls

- WASD: walk; mouse: look. Click the scene to request mouse capture.
- Left click: examine a nearby table, disciple or angel.
- 1–3: send the corresponding companion home or recall them. The throne room has its own rules.
- R: continuous walking; Escape: release the mouse and pause.
- Touch: drag to look, tap to examine, use the on-screen movement controls.

World and puzzle progress are saved in the browser. The pause menu has one master volume slider.

## Project layout

- `src/`: world simulation, room layouts, procedural geometry, audio, puzzles and interface controllers.
- `public/`: browser entry, styles, worklet score and bundled art.
- `dist/`: compiled static site, including the vendored Three.js module.
- `tests/`: Node test suites and local-only browser review fixtures.
- `docs/`: architecture, design records, source credits, verification and release history.
- `IMPLEMENTATION_PLAN.md`: durable implementation and acceptance record.

The room layouts are shared by rendering, movement and interaction. Witness behavior is modeled separately from its audio and visual presentation. Review fixtures are served locally by `scripts/serve.mjs` and are excluded from the published static directory.

See [architecture](docs/ARCHITECTURE.md), [seven rooms and homes](docs/SEVEN_ROOMS.md), [witness phenomena](docs/WITNESS_PHENOMENA.md), and [art and scripture sources](docs/ART_AND_NARRATION.md). Asset attribution is also available inside the game.

## Publishing

The existing Sites project is identified in `.openai/hosting.json`; its static directory is `dist/`. Publishing a GitHub commit does not automatically update the hosted game.

## Local studio

Starting the studio brings up the world and viewer. Agent scheduling waits
for a paired operator, including after a server restart. Closing the browser
leaves a running team working.

Use Node 24. After `pnpm install` and
`pnpm build`, `pnpm studio` serves the studio on port 26007. On a Sulion
node, `studio/install.sh <running-devenv-container>` starts a persistent
listener in the installed development image with automatic restart.
The listener checks its port by binding it before it starts the world. Use one listener per state directory.

Open the node's LAN address on port 26007. Run `pnpm pair` in this checkout
and enter the one-time code in the operator browser. A new pairing replaces
the previous browser. Use a trusted LAN because this is HTTP. The server
exposes no general shell, SQL or Sulion socket endpoint. Unpaired visitors
can observe at `/watch` or play at `/play`. Paired players also contribute
physical changes to the cathedral. The game runs in an opaque sandbox.
The frame receives only game saves and shared world data. Use `/test` for a
separate local copy that cannot publish physical changes.

To bring an old save across origins, run this version of the static game
on the old origin, pause and choose Export progress. Use Import progress
below the LAN game. The original browser save remains on its origin.
The importer also accepts a raw version 2 cathedral JSON save.

### Operations

- `~/.local/state/testament` holds SQLite world state, local releases and
  operator state. Keep it private.
- `pnpm verify:studio` exercises a disposable local studio, checks, recovery
  and two browser observers. `pnpm smoke` walks and pauses in the running
  playtest build. Both use Playwright Chromium and require no model runs.

### Agent scheduling

Use the control above the Work tab in the paired home page.

- **Start agents** begins scheduling. On a fresh project the PM goes first.
- **Pause agents** immediately stops dispatch and requests a Sulion interrupt
  for each live session. The viewer shows Pausing until Sulion confirms that
  all sessions have ended. Partial edits and unfinished phases remain.
- **Resume agents** starts a fresh PM session to review unfinished work,
  including changes left in the checkout. Other roles wait for the PM to
  exit successfully. If the review fails, the team stays paused.

After a restart, existing work appears under Resume. If sessions are still
running in Sulion, the viewer shows them and offers Pause. The world,
messages and activity remain available in all states.

The studio server polls `sulion project --tenant testament list testament`
every 15 seconds. It needs the Sulion CLI and local socket. In a Testament
session, `sulion plan phase assign 1 engine` makes phase 1 of the attached
plan eligible. The studio sends the phase, role, provider and instructions
as JSON on stdin to `sulion project --tenant testament launch testament`.
Sulion attaches the plan and marks the phase in progress before the agent runs.

Every invocation receives the [founding brief](studio/BRIEF.md) and the
selected [role skill](studio/roles/). Creative direction belongs to the team.
Any role can originate work and assign a ready phase to a teammate or
itself. The [PM](studio/roles/pm/SKILL.md) coordinates the work, keeps team
memory in Sulion plans and adjusts staffing and skills. The team aims for
a playable checkout demo about every three active hours. The PM manages the
target in the plan. A demo does not update the LAN release.

Each scheduling pass fills at most one of three independent slots.

| Slot | Roles | Work |
| --- | --- | --- |
| Writer | PM, Designer, Engine, Content, Compactor, Deleter | Shared checkout edits, integration and builds |
| Design | Puzzle Design, Art Direction, Language Design | Local studies, assets and prototypes, handed to a writer for integration |
| Tester | Play Tester, Review | Independent play and read-only review |

Assigned pending Sulion phases are the backlog. The PM sets priority in
phase titles with `[P1]`, `[P2]` (default) or `[P3]`. Each slot rotates
among eligible roles. Within a round, higher priority goes first and
[role weights](studio/roles.json) break ties randomly. The role gets its
highest priority ticket. Other roles can still create and assign tickets.

On each visit the PM runs `sulion project velocity testament` in its Sulion
session. The command reports completed phases, busy seconds, throughput and
ready tickets by role. The PM totals completions and busy time across each
slot's roles, excluding PM, to forecast work through the next check-in.
Sulion samples the most recent 50 ended sessions.
Retries cost time but count only once toward completion. The ready target
aims for 15% extra, rounded up when necessary to stay ahead. Below three
completed tickets, start with two writer, two design and one tester ticket.
The PM adjusts for ticket size and readiness.

The PM checks in first when due, initially every 30 minutes. Designer
can initiate work every 60 minutes, Content and each design specialist
every 90 minutes, measured from their last start. Each launch draws a
provider afresh. Play Tester draws Codex Astra 80% of the time. Art Direction
always uses Codex with image generation. New roles use a matching roster
entry and `studio/roles/<role>/SKILL.md`.

The studio requests an interrupt after 60 minutes for Play Tester or
30 minutes for other roles. It also interrupts after three
identical recognized build or test commands without an observed edit in
between. Workers report completion or blockage through `sulion plan phase set`.
An exit alone leaves unfinished work in progress. Assign the phase again
after the worker exits to retry it.

### Following the team

The paired home page shows the latest read from the Testament tenant.
The studio shares one scheduler snapshot across viewers. Only a paired
browser can read it. Sulion retains the underlying records.

- **Work** groups assigned, open phases by plan. Expand a phase to see
  its description and progress note. An unfinished phase has no live worker.
- **Messages** shows the latest 100 team messages. Filter by either role
  in the exchange or by a leading tag such as `[dissent]` or `[decision]`.
  Agents explain their choices here. Raw commands and transcripts stay out
  of the viewer.
- **Sessions** lists live runs and the last 50 ended runs. Expand a
  session's sent messages to see its contributions in the current window.
- **Team** shows the roster, slots, relative weights, provider chances and cadence.
