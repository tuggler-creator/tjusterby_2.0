# CLAUDE.md

This file provides guidance to AI coding agents (Claude Code, Codex, Copilot, Cursor and others) when working
with code in this repository. AGENTS.md is a symlink to this file, so both names always hold the same text: edit
CLAUDE.md.

Tjusterby Tycoon: a short incremental parody game, in Swedish, with a three.js diorama map. Plain
JavaScript (ES modules) built with Vite. README.md describes the game, both endings and the file layout.

## Docs

The rest of the reference lives in `docs/`. Read the parts your task touches before you start.

- [docs/architecture.md](docs/architecture.md): how the code is built. The three layers (`src/game.js` rules,
  `src/main.js` UI, `src/world/` map), the game state and every system's names, and how the map, roads and traffic
  are drawn. Read it before changing code.
- [docs/game-design.md](docs/game-design.md): how the game is meant to play. The loop, the two roads, the council,
  the villagers' anger, Borgåbladet and the other systems, Lovisa and the endings. Read it before changing a
  game system or adding a feature.

Keep them current: a change to how the code is built updates `architecture.md`, a change to how the game plays
updates `game-design.md` (and `README.md`).

## Workflow

Several people and their agents work here at once, so everyone follows the same steps.

### Read the issues board first

Before you start on any task, read the open issues on `Muksiz/tjusterby` (`gh issue list`, and
`gh issue list --label "in progress"`) to see what is being worked on, what is waiting, and whether your task
overlaps someone else's. Read the issues your task touches in full.

### Pull the latest `main` first

This repository moves quickly. Every time you start on something new, fetch and bring in the latest `main` before
you change anything (`git fetch origin`, then branch from `origin/main` or `git merge origin/main` into your
branch), so you build on what others have just merged and not on a stale copy.

### Work starts with an issue

Every piece of work has a GitHub issue before anyone starts on it.

- Look for an issue that covers the work (`gh issue list --search "…"`). If there is none, create one first: a
  clear title, what needs doing and why, and when it counts as done.
- Something that needs doing but is outside the task in hand (a bug you noticed, a follow-up, an idea) gets an
  issue of its own in `backlog`. Don't quietly fix it in an unrelated pull request, and don't leave it only in a
  chat or a code comment.
- One issue per piece of work. Split a big job into several issues and link them to each other.

### Keep the issue's state current

An issue's state shows who is doing what, so update it as the work moves, not only at the end. The state is a
label:

| State         | How it shows                                                         | When                                              |
|---------------|----------------------------------------------------------------------|---------------------------------------------------|
| `backlog`     | label                                                                | The issue exists, but no one has started on it.   |
| `in progress` | label, and the issue assigned to whoever runs the agent              | From the moment you start work.                   |
| `blocked`     | label, plus a comment saying what it waits on                        | Work can't go on until something else happens.    |
| `in review`   | label, and the pull request linked                                   | A pull request is open and waits for review.      |
| done          | the issue is closed (by the merged pull request: `Closes #N`)        | The change is merged to `main`.                   |

- An issue has one state label at a time: remove the old one when you add the next
  (`gh issue edit N --remove-label backlog --add-label "in progress"`).
- If a label doesn't exist yet, create it (`gh label create "in progress"`), or ask someone with access to.
- Before you start, check that the issue isn't already `in progress` with someone else. If it is, ask instead of
  starting.
- If you stop partway through, comment on what is done and what is left, and set the state back to `backlog`
  (or `blocked`).
- An issue that turns out not to be needed is closed as not planned, with a comment saying why.

### Branches, commits and pull requests

- Never commit to `main`: there are other developers. Work on a feature branch and open a pull request into `main`.
- If the person you work for already has an open pull request on GitHub (`gh pr list --author @me`), add your work to
  it: push your commits to its branch instead of opening a new pull request. Only open a new one when they have none.
- Put a `Closes #N` in the pull request's description for every issue it finishes, so merging closes them all. A pull
  request may finish several issues this way; move each to `in review` with the pull request linked.
- Write commit messages, code comments and pull request text in English. Everything the player sees is Swedish.
- Don't merge a pull request unless the person you work for tells you to (the human developer may merge their own pull request).

### Write your own tests

Prove that what you build works with headless tests of your own, written alongside the change. Don't rely on
trying it by hand or on reading the code. A new test is not necessary when the change or new feature is really
small (e.g. removing a button or minor UI/copy tweaks).

- Tests live in `tests/`, named `*.test.js`, and run with `bun test` (Bun's built-in runner, no extra packages).
  `tests/game.test.js` is an example to copy.
- Test the logic directly: the modules with no DOM or three.js (`src/game.js`, `src/paper.js`,
  `src/world/roadnet.js`, `roadgraph.js`, `roadgeom.js`, `land.js`, `traffic.js`, `beam.js`, `fishspot.js`,
  `view.js`). If what you build can't be tested that way, move its logic into a module that can be, and keep the
  drawing separate.
- Cover what the change is for, the edge cases, and that the features it touches still work. A bug fix gets a
  test that fails without the fix.
- Keep tests fast and deterministic: pass a seeded random source where the code takes one (`rnd`), and don't
  depend on timing.
- Never delete or weaken a test to make it pass. If a test is wrong, say why in the pull request.

### Before you open a pull request

There is no linter, so check by hand as well:

- Look at `main` again: `git fetch origin` and merge `origin/main` into your branch, resolve any conflicts, and
  run the checks below on the merged result. `main` has likely moved since you started.
- `bun test` passes, with any new tests among them.
- `bun run build` succeeds, and the build makes no external requests.
- For any change to the game's numbers or rules: `bun run sim 4 ostbanan` and `bun run sim 4 googol`. Both
  routes should still finish in about 45 minutes.
- Game rules stay in `src/game.js`, with no DOM or three.js, so the simulator keeps working.
- Update `README.md` and `docs/game-design.md` when gameplay changes, `docs/architecture.md` when the code's
  structure does, and this file when the commands, conventions or workflow do.
- Try the change in the game (`bun run dev`, and `?dev` for endless resources).

## Commands

```sh
bun install
bun run dev                        # Vite dev server; open with ?dev for endless resources (devFill)
                                   # /editor.html on it: the asset editor (vehicle models, written back to src)
bun scripts/model-import.js <tinker.obj> <obj.mtl> --name <n> --length <units>   # a Tinkercad model into src/assets/vehicles (its README)
bun run build                      # production build into dist/
bun run preview                    # serve the build
bun run sim [clicks/s] [ostbanan|googol]   # headless playthrough, prints a timeline of purchases
bun test                           # the headless tests in tests/ (and cinematics/intro/tests/)
bun cinematics/intro/render.js --song <file>   # render the intro cinematic to a video (see its README)
```

There is no linter. `bun test` runs the tests, and `bun run sim` is how balance changes are checked: both routes
should finish in about 45 minutes (e.g. `bun run sim 4 ostbanan` and `bun run sim 4 googol`).

## Conventions

- All player-facing text is Swedish. Places are real; people and companies may be real or invented (the tanker at the
  Sköldvik pier is the Eagle S). Borgåbladet's name is real, but what it prints is invented.
- Fonts are self-hosted via `@fontsource`; the build must make no external requests.
