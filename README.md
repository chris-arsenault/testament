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

Use Node 24 and the adjacent Sulion checkout. After `pnpm install` and
`pnpm build`, `pnpm studio` serves the studio on port 26007. On a Sulion
node, `studio/install.sh <running-devenv-container>` starts a persistent
listener in the installed development image with automatic restart.
The listener checks its port by binding it before it starts the world or
supervisor. Use one listener per state directory.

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

- `~/.local/state/testament` holds SQLite world state, local releases, queued
  and parked assignments, operator state and same-branch working copies.
  Keep it private. The supervisor writes status separately from the world.
- Pause stops new assignments. Cancel stops the running process group.
  Steer records direction for the next invocation. Assign queues a task.
  A task starting with “Dream” can finish with an observation alone.
- The supervisor draws a provider per invocation. Engine has a 20% Claude
  probability and Play Tester has 80%. The other draw uses Codex Astra.
  Checks have ten minutes and workers have thirty. Three attempts exhaust
  the assignment. Repeated unchanged checks reuse their result, then stop.
  Failed copies stay under `work/`. The release pointer changes only after
  compatibility, build, tests, browser smoke and independent playtesting.
- Register the studio with `pnpm enroll` from a Sulion terminal **only after**
  migration 0114 and the tenant-aware Sulion services have been installed
  and verified. Registration starts dispatch of the queued assignment.
  Claude and Codex use their signed-in subscriptions. Sulion registers the
  run, binds native session IDs, scopes database reads and carries mail.
  Testament controls scheduling, progress and release selection.
- `pnpm verify:studio` exercises a disposable local studio, checks, recovery
  and two browser observers. `pnpm smoke` walks and pauses in the running
  playtest build. Both use Playwright Chromium and require no model runs.
