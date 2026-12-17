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

The studio server polls `sulion project --tenant testament list testament`
every 15 seconds. It needs the Sulion CLI and local socket. In a Testament
session, `sulion plan phase assign 1 engine` makes phase 1 of the attached
plan eligible. The studio sends the phase, role, provider and instructions
as JSON on stdin to `sulion project --tenant testament launch testament`.
Sulion attaches the plan and marks the phase in progress before the agent runs.

The server rereads [role weights](studio/roles.json) on each scheduling pass.
It draws a role with pending work, then draws Claude or Codex using that
role's Claude probability. Up to two roles share the main checkout. Only
one can be a writer. Review and play testing receive read-only instructions.
Explicit assignments can run without a skill. Recurring check-ins require
`studio/roles/<role>/SKILL.md`, so PM check-ins begin when its skill exists.

While running, the studio requests an interrupt after 30 minutes or three
identical recognized build or test commands without an observed edit in
between. Workers report completion or blockage through `sulion plan phase set`.
An exit alone leaves unfinished work in progress. Assign the phase again
after the worker exits to retry it.
