# BUDGET — the governor

**The cap lives here, on the vocabulary — never on scripts or content.**
Scripts are the escape hatch: anything the commands can't do, compose as a script.

**Rules**
1. Growing the engine (a command / component / hook / system) **spends a slot**. Slots are
   scarce and mostly reserved on purpose.
2. A new command is justified **only** by a script that's already used *everywhere*
   (promotion). Being neat, general, or "obviously useful" is not justification.
3. A rarely-used command **demotes** back to a script, freeing its slot.
4. **Budget full → remove before you add.** No exceptions, no "just this one."
5. This file is the record. Any "can you add…" — from the author or from Claude — must
   point at a free slot or name what it deletes.

---

## Commands — 8 / 10

| slot | command | note |
|---|---|---|
| 1 | `set` | assignment to a component field or flag; NO arithmetic |
| 2 | `damage` | the arithmetic verb: `hp -= n`; routes through `onDeath` |
| 3 | `give` | add item to an inventory (default: player); leaves the map |
| 4 | `take` | remove item from an inventory |
| 5 | `spawn` | instantiate a template at a position |
| 6 | `remove` | delete an entity |
| 7 | `goto` | move the player to a room; runs its `onEnter` |
| 8 | `run` | invoke another script (composition + calling stdlib defaults) |
| 9 | — reserved — | candidate: `move` (reposition a non-player entity) |
| 10 | — reserved — | candidate: `roll` (seeded, deterministic randomness) |

Why 10 is plenty: `set` + polling **systems** collapse the obvious extras. open / close /
lock / unlock / extinguish / any toggle = `set`. Fire spread, death checks, enemy turns =
systems, not commands. `move` and `roll` are the two most likely promotions — named so the
reserve is concrete, unbuilt so the discipline is real.

## Components — 10 / 16

| component | fields | supplies default hook |
|---|---|---|
| `position` | x, y | — |
| `renderable` | glyph, name | — |
| `solid` | — | blocks movement |
| `portable` | — | `onBump → TakeItem` |
| `inventory` | items | — |
| `openable` | open, locked | `onBump → OpenDoor` |
| `talks` | script | `onBump → Talk` |
| `mortal` | hp, atk, hostile?, drops? | `onBump → Attack`, `onDeath → Die` |
| `flammable` | burning, fuel | — (handled by the fire system) |
| `exit` | to | on open + entered → `goto to` |

6 reserved.

## Hooks — 6 / 8

`onBump` · `onEnter` · `onTake` · `onDeath` · `onTurn` · `onFlag` — 2 reserved.

## Systems — 3

`fire-spread` · `death` · `enemy-turn`. Systems are engine internals (they read components
each turn); they don't spend command slots, but they get their own small cap: **≤ 8**.

---

## Promotion / demotion log

_Empty. When a script earns its way into the vocabulary, record here what was promoted,
which everywhere-usage justified it, and which slot it took._
