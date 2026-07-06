// Cartridge v1 — the FROZEN compile target.
//
// Author source (ascii maps, .yarn scripts, json entities) compiles to one of
// these. The phone player interprets it now; the real deterministic engine
// consumes it later. This file is a contract: change it only by minting v2,
// never by mutating v1.
//
// THE GOVERNOR (see BUDGET.md): the cap lives on COMMANDS, COMPONENTS, HOOKS,
// and SYSTEMS — the vocabulary. It never lives on SCRIPTS or ENTITIES — the
// content. Scripts are the escape hatch; a script used everywhere is the only
// thing that earns a new command slot.

export const CARTRIDGE_SCHEMA_VERSION = 1 as const;

// ── Commands (CAPPED at 10 — the only primitives that touch the world) ─────────
// Written as <<name args>> inside scripts. Scripts compose these freely.
export type CommandName =
  | "set" // set <target>.<field> = <value>   assignment; NO arithmetic
  | "damage" // damage <target> <n>              hp math; routes through onDeath
  | "give" // give <item> [to <inv>]           into an inventory; leaves the map
  | "take" // take <item> [from <inv>]         out of an inventory
  | "spawn" // spawn <template> at <x> <y>      instantiate an entity
  | "remove" // remove <target>                  delete an entity
  | "enter" // enter <room>                     move the player to a room; runs onEnter
  | "goto" // deprecated alias for "enter" (Yarn's <<jump>> is a node jump, not a room)
  | "run"; // run <script>                     invoke another script (Yarn-style node call)
// reserved (named, UNBUILT — the discipline): 'move', 'roll'

// ── Components (CAPPED at 16 — state as data, from a known set) ─────────────────
export type ComponentName = keyof Components;

export interface Components {
  position?: { x: number; y: number };
  renderable?: { glyph: string; name?: string };
  solid?: true;
  portable?: true;
  inventory?: { items: string[]; held?: string };
  openable?: { open: boolean; locked: boolean };
  talks?: { script: string };
  mortal?: { hp: number; atk: number; hostile?: boolean; drops?: string };
  flammable?: { burning: boolean; fuel: number };
  exit?: { to: string };
  /** A linked doorway: bumping teleports to the portal whose id is `link`. */
  portal?: { link?: string };
  // 5 reserved slots.
}

// ── Hooks (CAPPED at 8 — bind a script to an event) ────────────────────────────
export type HookName = "onBump" | "onEnter" | "onTake" | "onDeath" | "onTurn" | "onFlag" | "onUse";
export type Hooks = Partial<Record<HookName, string>>; // → script title
// 2 reserved slots.

// ── Entity = a component bag (+ hook overrides) — UNCAPPED ──────────────────────
// Components supply stdlib default hooks (openable→OpenDoor, portable→TakeItem,
// talks→Talk, hostile mortal→Attack/Die). `hooks` overrides them per entity.
export interface Entity {
  id: string;
  components: Components;
  hooks?: Hooks;
}

// ── Scripts — the ONE behavior/text type — UNCAPPED ────────────────────────────
// Narration, dialogue, encounters, and world-logic are all this. A script bound
// to a hook may emit no text (a silent command script). `self` = the entity it
// is bound to; `player` = the player entity.
export interface Script {
  title: string;
  steps: Step[];
}
export type Step =
  | { kind: "line"; speaker?: string; text: string }
  | { kind: "command"; command: CommandName; args: string[] }
  | { kind: "if"; cond: string; then: Step[]; else?: Step[] }
  | { kind: "choice"; options: Choice[] };
export interface Choice {
  text: string;
  if?: string; // guard over vars/state, e.g. "$nerve > 1"
  steps: Step[];
}

// ── World ──────────────────────────────────────────────────────────────────────
export interface Room {
  id: string;
  width: number;
  height: number;
  /** Rows of glyphs — terrain + spawn only (`@`). Entities overlay via position. */
  tiles: string[];
  legend: Record<string, TileType>;
  /** Entity instances. Each carries `components.position`. */
  entities: Entity[];
  /** Narration script run on entering (title = room id by convention). */
  onEnter?: string;
}
export interface TileType {
  type: "wall" | "floor" | "spawn" | (string & {});
  solid?: boolean;
}

// ── The cartridge ───────────────────────────────────────────────────────────────
export type VarValue = number | boolean | string;

export interface Cartridge {
  schemaVersion: 1;
  id: string;
  title: string;
  author?: string;
  entry: { room: string; spawn: [number, number] };
  rooms: Record<string, Room>;
  /** stdlib defaults + authored scripts. Behavior AND narration live here. */
  scripts: Record<string, Script>;
  /** Named component bags without a fixed position, for the `spawn` command. */
  templates?: Record<string, Entity>;
  /** Initial flag/variable state. Quest flags ARE variables. */
  vars?: Record<string, VarValue>;
}
