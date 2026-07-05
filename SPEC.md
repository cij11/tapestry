# tapestry — spec

## 1. Thesis

Author small games **outside** the shifting engine, against a **frozen** compile target,
and play them **on your phone**. Your real asset is the *source* (ascii maps + `.yarn`
scripts + entities). The `Cartridge` is a **rebuildable artifact**: pin the schema you
target now (v1), keep your source, recompile to v2 when the engine grows.

## 2. Pipeline

```
  source/                        packages/compiler          packages/player (PWA)
  ├─ cartridge.json   ─┐
  ├─ world/*.map       ├─►  compile()  ─►  cartridge.compiled.json  ─►  play on phone
  ├─ world/legend.json │        (frozen Cartridge v1)                   (author + Play
  ├─ entities/*.json   │                                                 in one app)
  ├─ dialogue/*.yarn   │
  └─ stdlib/*.yarn    ─┘
```

## 3. The whole model, on one screen

Everything is one of two things: **vocabulary** (capped — the engine) or **arrangements**
(free — content). This split *is* the design.

**Capped — the engine. Growing it spends a scarce slot; see `BUDGET.md`.**
- **Commands** — the ≤10 primitives that touch the world (`<<set>>`, `<<damage>>`…),
  written inside scripts.
- **Components** — named state on entities (`openable`, `mortal`…).
- **Hooks** — event slots that bind a script to an event (`onBump`, `onDeath`…).
- **Systems** — per-turn engine loops (fire spread, death, enemy turns).

**Free — content. Make as much as you want, forever.**
- **Scripts** — narration + branching + commands. *One type* covers narration, dialogue,
  encounters, and world-logic.
- **Entities** — component bags (+ hook overrides).
- **Rooms** and every arrangement of the above.

### The governor

- The cap sits on **commands**, never on **scripts**. Scripts are the **escape hatch** —
  anything the commands can't do, you compose as a script. Write ten thousand; the engine
  never grows.
- **Promotion:** a script used *everywhere* is the signal — and the *only* justification —
  to spend a slot and elevate it to command #N. Ubiquity earns the slot; novelty doesn't.
- **Demotion:** a command that's rarely used demotes back to a script, freeing its slot.
- **Full budget → remove before you add.** The ledger is `BUDGET.md`, and it's the thing
  to hold the engine (and me) to.

## 4. Behavior = scripts bound to hooks

The Cartridge WHEN/IF/DO model, realized in **one surface**:

- **WHEN** → a **hook** (`onBump`, `onEnter`, `onDeath`…)
- **IF** → `<<if $x>>` inside the script
- **DO** → `<<commands>>`

Components ship **default scripts** — a small **stdlib** (`content/stdlib`): `openable →
OpenDoor`, `portable → TakeItem`, `talks → Talk`, hostile `mortal → Attack`/`Die`. Defaults
are **content you can open and read**, not hidden engine code. Override a hook per entity;
extend by `<<run OpenDoor>>` then adding your own lines. `self` is what makes one `OpenDoor`
serve every door.

## 5. Source format

A game is a folder. See `content/example` ("The Brass Key").

- **`cartridge.json`** — manifest: `id`, `title`, `author`, `schemaVersion`, `entry`, `vars`.
- **`world/<room>.map`** — ascii grid, **terrain + spawn only** (`#` wall, `.` floor, `@`
  spawn/arrival). One per room.
- **`world/legend.json`** — glyph → tile type (`solid?`). Terrain glyphs only.
- **`entities/*.json`** — entities as **component bags** (+ optional `hooks` overrides),
  each tagged with its `room`. Overlaid on terrain at `components.position`.
- **`dialogue/*.yarn`** — **scripts** (Yarn subset): text + `<<commands>>` + `<<if>>` +
  choices. **Quest flags ARE Yarn variables.** A room's `onEnter` narration is the script
  whose title matches the room id.
- **`stdlib/*.yarn`** — the default scripts components reference.

## 6. UI — two panes (phone)

**MAP** (ascii grid) left, **TEXT** (narration + dialogue + choices) right. Walk on the
left; the world talks on the right.

```
  ┌──────────────┬──────────────────┐
  │ ############ │  Barkeep Mara:   │   PLAY MODE
  │ #....$.....# │  You look lost,  │   left = walk the map
  │ #...@..K...# │  friend.         │   right = narration + tap-able
  │ #.........+# │                  │          choices
  │ ############ │  > I'm looking…  │
  │  dpad ▲▼◀▶   │  > Nothing.      │
  └──────────────┴──────────────────┘
```

Editing swaps the *opposite* pane: **edit map** → left keeps the map (tap-paint), right
becomes the **glyph/entity palette**; **edit text** → right keeps the text, left becomes
the **Yarn editor**. One screen, one mental model — you never leave the game to edit it.

## 7. Runtime semantics

1. Load the entry room: render terrain from `tiles`/`legend`, overlay entities at their
   `position`, place the player at `@`. Run the room's `onEnter` script into the TEXT pane.
2. **Move** into an adjacent tile if not `solid` and no blocking entity.
3. **On bumping an entity** → run its `onBump` script (the component default unless the
   entity overrides the hook). Output goes to the TEXT pane.
4. **Each turn** (one player action = one turn) the **systems** step: fire spreads and
   damages, `hp ≤ 0` fires `onDeath`, adjacent hostiles retaliate.
5. **Script VM** steps a script: `line` → TEXT, `command` → world, `if` → branch,
   `choice` → tap-able options whose guard passes. Vars persist for the session — they
   are the save state.

No physics, no float math — deterministic by nature.

## 8. The vocabulary (v1) — ledger in `BUDGET.md`

- **Commands** (8 spent / 10 cap): `set` `damage` `give` `take` `spawn` `remove` `goto`
  `run`. Reserved: `move`, `roll`.
- **Components** (10 / 16): `position` `renderable` `solid` `portable` `inventory`
  `openable` `talks` `mortal` `flammable` `exit`.
- **Hooks** (6 / 8): `onBump` `onEnter` `onTake` `onDeath` `onTurn` `onFlag`.
- **Systems**: fire-spread · death · enemy-turn.

## 9. Discipline (anti-balloon)

Authoring never adds *capabilities*, only *arrangements*. A new monster is components +
numbers + maybe a script. A new puzzle is a hook wiring existing commands. You can build a
hundred rooms and never touch the vocabulary. The day you genuinely need `move` or `roll`,
you promote it *deliberately* — because a script proved it belonged — not by accident.

## 10. Roadmap

- **new project = blank room**: `content/blank` — one room, a spawn, and an `onEnter` that
  says "You're in an empty room."
- **v1 vertical slice**: `content/example` — walk the tavern, take the key (which unlocks
  the cellar door via a script), fight the rat (bump-to-attack), and face the smuggler
  (an `onBump` override → dialogue-combat, no melee). Every interaction runs a real script.
- **build**: the **compiler** (source → v1, incl. the minimal Yarn-subset parser that owns
  the `<<command>>` syntax) and the **PWA player** (the §7 runtime + ascii tap-editor).
- **later — bridge**: a `Cartridge` v1 reader in the real engine, so hand-authored content
  plays there and gets real mechanics grafted onto the Yarn-declared encounters.
