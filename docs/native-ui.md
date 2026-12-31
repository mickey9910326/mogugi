# The native UI

mogugi has two programs: the backend (Go, `cmd/mogugi`) and the UI (Rust with
[Slint](https://slint.dev), `native/`). The backend starts the UI and restarts it after a crash.
Everything the UI shows is worked out by the TypeScript of the web UI, run by a small
interpreter (QuickJS) inside the UI program. Rust and Slint only draw.

    backend ──HTTP/WebSocket──▶ scripts (front/src/native + shared code) ──JSON views──▶ Slint
            ◀──────actions from the window: Act.* ─────────────────────────────────────┘

Why: the rules exist once, their vitest tests hold for both UIs, and no browser is loaded.

## Parts

| Where | What |
|---|---|
| `front/src/native/` | browser stand-ins, `publish`, `onActions`, one file per tab in `tabs/` |
| `native/src/fonts.rs` | the font of all windows (`Theme.font`), chosen in the settings; a new window calls `view::use_font` |
| `win::zoom` in `native/src/win.rs` | the size of the text: the .slint files are drawn for 15 px and the main and chart windows are scaled as a whole to the chosen size (13 by default) |
| `front/native.build.mjs` | bundles them to `native/gen/main.js` and `overlay.js` |
| `native/src/engine.rs` | the interpreter on its own thread, with HTTP, sockets and SQLite |
| `native/src/view.rs` | JSON → Slint globals: `views!`, `adopt!`, `wire_common!` |
| `native/ui/widgets.slint` | shared widgets; look here before drawing something new |
| `native/ui/tabs/<id>.slint`, `native/src/tabs/<id>.rs` | one tab |

Build with `./build.ps1`, or `-UIOnly` without the web page. `-Trial` uses the `trial` cargo profile: sooner built but larger, never for a release. The UI is a 32-bit program because the scripts' data then takes half the memory.

A release is still one exe: `ui-lib.ps1` packs the UI into `internal/shell/ui/` for `go:embed`, and the
backend writes it beside itself when it differs (`extract.go`). `MOGUGI_UI` names another UI program.

## Backend and UI

Besides HTTP and the socket they talk in lines, `name`, a tab, then JSON: the backend writes to the UI's
stdin, the UI to its stdout (its stderr goes to the log). The closed pipe ends the UI.

| From | Messages |
|---|---|
| backend | `win:show-main`, `win:quit`, `win:overlay-open/close/show/hide/raise`, `win:overlay-bounds [x,y,w,h]`, `win:overlay-through bool`, `overlay:state`, `config:changed` |
| UI | `overlay:*` (as in `overlayProtocol.ts`), `replay:start`, `replay:stop`, `win:bounds`, `desktop:tray-hint-ack`, `control:open-browser` |

The UI holds the game databases open, so an update calls `UI.Pause()` before it replaces them.
The backend follows the game window, owns the hotkeys and saves the settings (`internal/shell/`).

## Title bar

The main window has no frame of Windows: `TitleBar` in `native/ui/shell.slint` draws it.
`own_title_bar` in `native/src/win.rs` tells Windows which part moves the window (`Shell.grip`, everything left of the
first button) and which edges size it, so snapping, double click and the animations stay those of Windows.
Chart windows keep the normal title bar.

## Overlay

A second interpreter runs `front/src/native/overlay.ts`. Locked, `clusters()` joins overlapping frames and
each group gets a window of its own size (`native/src/overlay.rs`); while the layout is edited there is one
window over the whole game. `overlayDraw.ts` works out every position, Slint only draws them.

## Chart windows

The skill table and the status timeline open in windows of their own (`front/src/native/charts.ts`,
`native/src/charts.rs`). They share the main interpreter and the rules of the web chart pages
(`front/src/chart/views/`). Every window has an id, and its views and actions are named `<id>/…`;
`wire_common!` takes that prefix. The battle tab keeps working out the fight while one is open, also when
the main window is hidden.

| Event from the scripts | Meaning |
|---|---|
| `win:chart-open {id, kind, shift}` | open the window, or bring it to the front |
| `win:chart-close id` | close it; closing by hand comes back as the action `charts.closed` |

## Adding or changing a tab

1. **Logic**: what both UIs need lives in a composable `useXxx.ts` next to the Vue tab. If it is still
   inside `<script setup>`, move it out unchanged and let the Vue file call it; its tests must stay green.
2. **Script**: `front/src/native/tabs/<id>.ts` calls the composable inside its `TabSetup` and sends views:
   `publish('<id>.list', () => ({ rows: … }), { active })`. It is sent when it changes, at most every
   200 ms, and not while `active()` is false. Send finished texts and small numbers, never raw data.
   `onActions('<id>', { pick: (id: string) => … })` handles what the window asks for.
3. **Window**: `native/ui/tabs/<id>.slint` has one `export struct` per view shape, one `export global`
   with an `in property` per channel, and the component `<Id>Tab`. Structs need
   `@rust-attr(derive(serde::Deserialize)) @rust-attr(serde(default, rename_all = "camelCase"))`.
4. **Wiring**: `native/src/tabs/<id>.rs` names the structs in `adopt!` (with their list fields) and the
   channels in `views!`; the structs and the global are exported on the tab's line in `ui/app.slint`.

`tabs/battle.*` shows all of it.

## Rules

- The scripts run in an interpreter, about 30 times slower than a browser. Work that grows with the
  session must be incremental or cached; a list of thousands of rows is sent in pages or as a window.
- Work that follows new data runs through `spend()` (`load.ts`): timers, watchers and views already do.
  It pauses after costly work, so the scripts stay near a tenth of a core in a fight, but never for more
  than three seconds (0.2 in the overlay).
- Long texts of tooltips are not sent ahead: `tip-key: "name:arg"` asks `tipSource('name', arg => …)`.
- `document`, `window.open`, `Intl` and layout do not exist; `prelude.ts` lists what does.
- Actions: `Act.run(name)`, `.text(name, s)`, `.int`, `.flag(name, bool)`, `.pair(name, a, b)` → `[a, b]`,
  `.at(name, key, x, y)` → `{ key, x, y }`, `.range(name, a, b)` → `[a, b]`, `.move(name, key, from, to)`.
- Menus: call the shared `useContextMenu().open(at(p), items)`; the window draws it. Toasts: `useToast()`.
- Icons: `Mdi.<name>` for Material icons (after adding one, run `native/tools/subset_icons.py`),
  `GameIcon { kind; id; }` for pictures of the game.
- Slint: use `content-width`, define a component before its use, draw long lists with `ListView`.

## Checking it

`cargo test --release` in `native/` runs the fight statistics inside the interpreter and compares them with
the numbers Node gets from the same code (`front/scripts/nativeParity.test.ts` writes those).
`native/tests/scripts.rs` starts and stops both scripts against an empty backend. A panic on any thread, also
a script that does not start, ends the UI with an error, and the backend starts it again.
`./build.ps1 -Test` runs these, clippy and the Go tests.
`native/measure.ps1` prints memory and CPU of the running programs.

`go run ./tools/bench` measures a build: start, memory and the CPU in a fight, in about a minute. It runs a copy
on a hidden desktop and only replays, so mogugi may be capturing meanwhile. Name two builds to compare them. The
recording is not in the repo: `../mogugi-fixtures/bench/` holds `raid.ndjson.gz`, whose last 45 s have the time they
are due (`"Ms"`, see `pacedAt`), and `data/` with the records the tabs show. It needs an activated `bin/license.dat`.

## Looking at it

`MOGUGI_UI_SNAPSHOTS=<folder>`: a file `<name>.want` in that folder is answered with `<name>.png`,
also while the screen is locked.
