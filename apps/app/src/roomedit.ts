import type { Cartridge, Entity, Room } from "@tapestry/schema";
import type { Store } from "./store.ts";

// The delightful-ascii half: tap-paint terrain, stamp entities from a palette,
// tap-select to edit properties, link rooms via a door's exit. Every change goes
// through the store (undo + autosave). Play reflects edits on next entry.

type Tool = "wall" | "floor" | "spawn" | "erase" | "select" | EntityKind;
type EntityKind = "door" | "item" | "npc" | "enemy" | "barrel" | "portal";

const TERRAIN: Array<{ tool: Tool; label: string }> = [
  { tool: "wall", label: "▓ Wall" },
  { tool: "floor", label: "· Floor" },
  { tool: "spawn", label: "@ Spawn" },
  { tool: "erase", label: "⌫ Erase" },
];
const STAMPS: Array<{ tool: EntityKind; label: string }> = [
  { tool: "door", label: "+ Door" },
  { tool: "item", label: "$ Item" },
  { tool: "npc", label: "K NPC" },
  { tool: "enemy", label: "r Enemy" },
  { tool: "barrel", label: "o Barrel" },
  { tool: "portal", label: "◊ Portal" },
];

export class RoomEditor {
  readonly root = document.createElement("div");
  private tool: Tool = "wall";
  private roomId: string;
  private selId: string | null = null;
  private painting = false;

  constructor(
    private store: Store,
    private onTest: (roomId?: string) => void,
  ) {
    this.root.className = "editor";
    this.roomId = Object.keys(store.cart.rooms)[0] ?? "";
    store.subscribe(() => this.render());
    this.render();
  }

  focus(roomId: string, entityId?: string): void {
    if (this.cart().rooms[roomId]) this.roomId = roomId;
    this.selId = entityId ?? null;
    if (entityId) this.tool = "select";
    this.render();
  }

  // Link a portal to another (bidirectional): setting A→B also sets B→A.
  private linkPortal(ent: Entity, target: string): void {
    const p = ent.components.portal;
    if (!p) return;
    if (p.link) {
      const old = findPortalEntity(this.cart(), p.link);
      if (old?.components.portal?.link === ent.id) old.components.portal.link = undefined;
    }
    if (target) {
      p.link = target;
      const other = findPortalEntity(this.cart(), target);
      if (other?.components.portal) other.components.portal.link = ent.id;
    } else {
      p.link = undefined;
    }
  }

  private cart(): Cartridge {
    return this.store.cart;
  }
  private room(): Room | undefined {
    return this.cart().rooms[this.roomId];
  }

  private render(): void {
    const cart = this.cart();
    if (!cart.rooms[this.roomId]) this.roomId = Object.keys(cart.rooms)[0] ?? "";
    this.root.replaceChildren();
    this.root.append(this.roomBar(), this.toolbar(), this.canvasWrap(), this.propsPanel());
  }

  // ── room bar ────────────────────────────────────────────────────────────────
  private roomBar(): HTMLElement {
    const bar = div("bar wrap");
    const sel = document.createElement("select");
    sel.className = "sel";
    for (const id of Object.keys(this.cart().rooms)) {
      const o = document.createElement("option");
      o.value = id;
      o.textContent = id === this.cart().entry.room ? `★ ${id}` : id;
      if (id === this.roomId) o.selected = true;
      sel.append(o);
    }
    sel.addEventListener("change", () => {
      this.roomId = sel.value;
      this.selId = null;
      this.render();
    });
    bar.append(sel);
    bar.append(
      btn("＋ Room", () => this.addRoom()),
      btn("✨ Note", () => this.addNote()),
      btn("★ Entry", () => this.store.edit(() => (this.cart().entry.room = this.roomId))),
      btn("↶", () => this.store.undo(), !this.store.canUndo()),
      btn("↷", () => this.store.redo(), !this.store.canRedo()),
      btn("▶ Test", () => this.onTest(this.roomId), false, "accent"),
    );
    return bar;
  }

  private addRoom(): void {
    const id = uniqueKey("room", this.cart().rooms);
    this.store.edit(() => {
      this.cart().rooms[id] = {
        id,
        width: 9,
        height: 7,
        tiles: blankTiles(9, 7),
        legend: {
          "#": { type: "wall", solid: true },
          ".": { type: "floor" },
          "@": { type: "spawn" },
        },
        onEnter: undefined,
        entities: [],
      };
    });
    this.roomId = id;
    this.selId = null;
    this.render();
  }

  // "New Note": a self-contained room + spawn + character + item + narration,
  // playable immediately. This app's version of "New Note" — jot an idea fast.
  private addNote(): void {
    const id = uniqueKey("note", this.cart().rooms);
    const talkId = `${id}_hello`;
    this.store.edit(() => {
      const c = this.cart();
      const npc = makeEntity("npc", 3, 3, `${id}_npc`);
      if (npc.components.talks) npc.components.talks.script = talkId;
      const item = makeEntity("item", 5, 3, `${id}_item`);
      const tiles = blankTiles(9, 7);
      const mid = tiles[3];
      if (mid) tiles[3] = `${mid.slice(0, 4)}@${mid.slice(5)}`;
      c.rooms[id] = {
        id,
        width: 9,
        height: 7,
        tiles,
        legend: {
          "#": { type: "wall", solid: true },
          ".": { type: "floor" },
          "@": { type: "spawn" },
        },
        onEnter: id,
        entities: [npc, item],
      };
      c.scripts[id] = {
        title: id,
        steps: [
          {
            kind: "line",
            speaker: "Narrator",
            text: "A fresh room. Walk around; open Rooms to shape it, Scripts to write.",
          },
        ],
      };
      c.scripts[talkId] = {
        title: talkId,
        steps: [
          {
            kind: "line",
            speaker: "Someone",
            text: "Hello — I'm a placeholder. Edit me in Scripts.",
          },
        ],
      };
    });
    this.roomId = id;
    this.selId = null;
    this.render();
    this.onTest(id);
  }

  // ── toolbar ─────────────────────────────────────────────────────────────────
  private toolbar(): HTMLElement {
    const bar = div("bar wrap");
    for (const t of [...TERRAIN, { tool: "select" as Tool, label: "⊙ Select" }, ...STAMPS]) {
      bar.append(btn(t.label, () => this.pick(t.tool), false, this.tool === t.tool ? "on" : ""));
    }
    return bar;
  }
  private pick(t: Tool): void {
    this.tool = t;
    this.render();
  }

  // ── canvas ──────────────────────────────────────────────────────────────────
  private canvasWrap(): HTMLElement {
    const wrap = div("edit-canvas-wrap");
    const room = this.room();
    if (!room) return wrap;
    const canvas = document.createElement("canvas");
    canvas.className = "edit-canvas";
    const cell = Math.max(10, Math.floor(360 / room.width));
    canvas.width = cell * room.width;
    canvas.height = cell * room.height;
    wrap.append(canvas);

    const at = (e: PointerEvent): { x: number; y: number } => {
      const r = canvas.getBoundingClientRect();
      const x = Math.floor(((e.clientX - r.left) * (canvas.width / r.width)) / cell);
      const y = Math.floor(((e.clientY - r.top) * (canvas.height / r.height)) / cell);
      return { x, y };
    };
    canvas.addEventListener("pointerdown", (e) => {
      const { x, y } = at(e);
      if (this.tool === "select" || isStamp(this.tool)) {
        this.applyAt(x, y);
      } else {
        this.painting = true;
        this.store.begin();
        this.paint(x, y);
        this.drawInto(canvas, cell);
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!this.painting) return;
      const { x, y } = at(e);
      this.paint(x, y);
      this.drawInto(canvas, cell);
    });
    const end = (): void => {
      if (this.painting) {
        this.painting = false;
        this.store.commit();
      }
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointerleave", end);

    this.drawInto(canvas, cell);
    return wrap;
  }

  private drawInto(canvas: HTMLCanvasElement, cell: number): void {
    const ctx = canvas.getContext("2d");
    const room = this.room();
    if (!ctx || !room) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = `${Math.floor(cell * 0.8)}px ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let y = 0; y < room.height; y++) {
      const line = room.tiles[y] ?? "";
      for (let x = 0; x < room.width; x++) {
        const g = line[x] ?? " ";
        ctx.strokeStyle = "#221d17";
        ctx.strokeRect(x * cell, y * cell, cell, cell);
        if (g === "#") {
          ctx.fillStyle = "#2a241c";
          ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
        } else if (g === "@") {
          ctx.fillStyle = "#e8c47a";
          ctx.fillText("@", x * cell + cell / 2, y * cell + cell / 2);
        }
      }
    }
    for (const e of room.entities) {
      const p = e.components.position;
      if (!p) continue;
      if (e.id === this.selId) {
        ctx.fillStyle = "rgba(232,196,122,0.25)";
        ctx.fillRect(p.x * cell, p.y * cell, cell, cell);
      }
      ctx.fillStyle = "#c9b892";
      ctx.fillText(
        e.components.renderable?.glyph ?? "?",
        p.x * cell + cell / 2,
        p.y * cell + cell / 2,
      );
    }
  }

  private inBounds(x: number, y: number): boolean {
    const r = this.room();
    return !!r && x >= 0 && y >= 0 && x < r.width && y < r.height;
  }

  private paint(x: number, y: number): void {
    const room = this.room();
    if (!room || !this.inBounds(x, y)) return;
    const ch = this.tool === "wall" ? "#" : this.tool === "spawn" ? "@" : ".";
    const row = room.tiles[y];
    if (row === undefined) return;
    room.tiles[y] = row.slice(0, x) + ch + row.slice(x + 1);
    if (this.tool === "erase") {
      room.entities = room.entities.filter((e) => {
        const p = e.components.position;
        return !(p && p.x === x && p.y === y);
      });
    }
  }

  private applyAt(x: number, y: number): void {
    const room = this.room();
    if (!room || !this.inBounds(x, y)) return;
    const hit = room.entities.find((e) => {
      const p = e.components.position;
      return p && p.x === x && p.y === y;
    });
    if (this.tool === "select") {
      this.selId = hit ? hit.id : null;
      this.render();
      return;
    }
    if (isStamp(this.tool)) {
      if (hit) return; // don't stack
      const id = uniqueEntityId(this.tool, this.cart());
      const ent = makeEntity(this.tool, x, y, id);
      this.store.edit(() => room.entities.push(ent));
      this.selId = id;
      this.render();
    }
  }

  // ── properties ────────────────────────────────────────────────────────────────
  private propsPanel(): HTMLElement {
    const panel = div("props");
    const room = this.room();
    const ent = room?.entities.find((e) => e.id === this.selId);
    if (!ent) {
      panel.append(hint("Pick a tool and tap the grid. Use ⊙ Select to edit an entity."));
      return panel;
    }
    const c = ent.components;
    panel.append(rowLabel(`${ent.id}`));
    panel.append(
      field("Name", c.renderable?.name ?? "", (v) => {
        if (c.renderable) c.renderable.name = v;
      }),
    );
    panel.append(
      field("Glyph", c.renderable?.glyph ?? "?", (v) => {
        if (c.renderable) c.renderable.glyph = v.slice(0, 1) || "?";
      }),
    );
    if (c.exit) {
      panel.append(
        selectField("Exit → room", c.exit.to, Object.keys(this.cart().rooms), (v) => {
          if (c.exit) c.exit.to = v;
        }),
      );
    }
    if (c.portal) {
      const others = allPortals(this.cart()).filter((pid) => pid !== ent.id);
      panel.append(
        selectField("Link → portal", c.portal.link ?? "", ["", ...others], (v) =>
          this.linkPortal(ent, v),
        ),
      );
    }
    if (c.openable) {
      panel.append(
        checkField("Locked", c.openable.locked, (v) => {
          if (c.openable) c.openable.locked = v;
        }),
      );
    }
    if (c.talks) {
      panel.append(
        selectField("Talks → script", c.talks.script, Object.keys(this.cart().scripts), (v) => {
          if (c.talks) c.talks.script = v;
        }),
      );
    }
    if (c.mortal) {
      panel.append(
        numField("HP", c.mortal.hp, (v) => {
          if (c.mortal) c.mortal.hp = v;
        }),
        numField("Attack", c.mortal.atk, (v) => {
          if (c.mortal) c.mortal.atk = v;
        }),
      );
    }
    // hook wiring — the "link scripts to things" surface
    for (const hook of ["onBump", "onTake", "onDeath"] as const) {
      const current = ent.hooks?.[hook] ?? "";
      panel.append(
        selectField(hook, current, ["", ...Object.keys(this.cart().scripts)], (v) => {
          ent.hooks = ent.hooks ?? {};
          if (v) ent.hooks[hook] = v;
          else delete ent.hooks[hook];
        }),
      );
    }
    panel.append(
      btn(
        "Delete entity",
        () => {
          this.store.edit(() => {
            const r = this.room();
            if (r) r.entities = r.entities.filter((e) => e.id !== this.selId);
          });
          this.selId = null;
          this.render();
        },
        false,
        "danger",
      ),
    );

    // commit edits (from the closures above) on any change within the panel
    panel.addEventListener("change", () => this.store.edit(() => {}));
    return panel;
  }
}

// ── entity presets ────────────────────────────────────────────────────────────
function makeEntity(kind: EntityKind, x: number, y: number, id: string): Entity {
  const position = { x, y };
  switch (kind) {
    case "door":
      return {
        id,
        components: {
          position,
          renderable: { glyph: "+", name: "door" },
          solid: true,
          openable: { open: false, locked: false },
          exit: { to: "" },
        },
      };
    case "item":
      return {
        id,
        components: { position, renderable: { glyph: "$", name: "item" }, portable: true },
      };
    case "npc":
      return {
        id,
        components: {
          position,
          renderable: { glyph: "K", name: "someone" },
          solid: true,
          talks: { script: "" },
        },
      };
    case "enemy":
      return {
        id,
        components: {
          position,
          renderable: { glyph: "r", name: "creature" },
          mortal: { hp: 3, atk: 1, hostile: true },
        },
      };
    case "portal":
      return {
        id,
        components: { position, renderable: { glyph: "◊", name: "portal" }, portal: {} },
      };
    default:
      return {
        id,
        components: {
          position,
          renderable: { glyph: "o", name: "barrel" },
          solid: true,
          flammable: { burning: false, fuel: 5 },
        },
      };
  }
}

function isStamp(t: Tool): t is EntityKind {
  return (
    t === "door" || t === "item" || t === "npc" || t === "enemy" || t === "barrel" || t === "portal"
  );
}
function allPortals(cart: Cartridge): string[] {
  const out: string[] = [];
  for (const room of Object.values(cart.rooms))
    for (const e of room.entities) if (e.components.portal) out.push(e.id);
  return out;
}
function findPortalEntity(cart: Cartridge, id: string): Entity | undefined {
  for (const room of Object.values(cart.rooms))
    for (const e of room.entities) if (e.id === id && e.components.portal) return e;
  return undefined;
}
function uniqueEntityId(kind: string, cart: Cartridge): string {
  const taken = new Set<string>();
  for (const r of Object.values(cart.rooms)) for (const e of r.entities) taken.add(e.id);
  let n = 1;
  while (taken.has(`${kind}_${n}`)) n++;
  return `${kind}_${n}`;
}
function uniqueKey(prefix: string, obj: Record<string, unknown>): string {
  let n = 1;
  while (obj[`${prefix}_${n}`]) n++;
  return `${prefix}_${n}`;
}
function blankTiles(w: number, h: number): string[] {
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    if (y === 0 || y === h - 1) rows.push("#".repeat(w));
    else rows.push(`#${".".repeat(w - 2)}#`);
  }
  return rows;
}

// ── tiny DOM builders ─────────────────────────────────────────────────────────
function div(cls: string): HTMLElement {
  const d = document.createElement("div");
  d.className = cls;
  return d;
}
function btn(label: string, onClick: () => void, disabled = false, cls = ""): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = `btn ${cls}`.trim();
  b.textContent = label;
  b.disabled = disabled;
  b.addEventListener("click", onClick);
  return b;
}
function hint(text: string): HTMLElement {
  const p = document.createElement("p");
  p.className = "muted";
  p.textContent = text;
  return p;
}
function rowLabel(text: string): HTMLElement {
  const h = document.createElement("div");
  h.className = "prop-title";
  h.textContent = text;
  return h;
}
function field(label: string, value: string, onInput: (v: string) => void): HTMLElement {
  const wrap = div("row");
  const l = document.createElement("label");
  l.textContent = label;
  const i = document.createElement("input");
  i.value = value;
  i.addEventListener("input", () => onInput(i.value));
  wrap.append(l, i);
  return wrap;
}
function numField(label: string, value: number, onInput: (v: number) => void): HTMLElement {
  return field(label, String(value), (v) => onInput(Number(v) || 0));
}
function selectField(
  label: string,
  value: string,
  options: string[],
  onInput: (v: string) => void,
): HTMLElement {
  const wrap = div("row");
  const l = document.createElement("label");
  l.textContent = label;
  const s = document.createElement("select");
  for (const opt of options) {
    const o = document.createElement("option");
    o.value = opt;
    o.textContent = opt === "" ? "—" : opt;
    if (opt === value) o.selected = true;
    s.append(o);
  }
  s.addEventListener("change", () => onInput(s.value));
  wrap.append(l, s);
  return wrap;
}
function checkField(label: string, value: boolean, onInput: (v: boolean) => void): HTMLElement {
  const wrap = div("row");
  const l = document.createElement("label");
  l.textContent = label;
  const i = document.createElement("input");
  i.type = "checkbox";
  i.checked = value;
  i.addEventListener("change", () => onInput(i.checked));
  wrap.append(l, i);
  return wrap;
}
