import type { Cartridge, Components, Entity, Room, Step, VarValue } from "@tapestry/schema";

// A live entity is a mutable clone of a cartridge entity (open/hp/removed change
// during play). The player is modelled as one too, so `player.mortal.atk` etc.
// resolve through the same path machinery as any entity.
export interface Live {
  id: string;
  components: Components;
  hooks?: Entity["hooks"];
  removed?: boolean;
}

export interface Presenter {
  line(speaker: string | undefined, text: string): Promise<void>;
  choose(options: string[]): Promise<number>;
  flash(id: string, color: string): void;
  floatText(x: number, y: number, text: string, color: string): void;
  shake(mag: number): void;
  redraw(): void;
  hud(): void;
}

export interface Snapshot {
  vars: Record<string, VarValue>;
  roomId: string;
  player: Live;
  worlds: Record<string, Live[]>;
  carried: Live[];
  seq: number;
}

type Dict = Record<string, unknown>;

export class Game {
  readonly cart: Cartridge;
  private present: Presenter;
  vars: Record<string, VarValue> = {};
  roomId = "";
  player!: Live;
  private worlds = new Map<string, Map<string, Live>>();
  private playerMaxHp = 5;
  private seq = 0;
  busy = false;
  private walking = false;
  private carried = new Map<string, Live>();
  private useTarget?: Live;
  private runId = 0;
  onChange: (() => void) | null = null;

  constructor(cart: Cartridge, present: Presenter) {
    this.cart = cart;
    this.present = present;
  }

  // ── lifecycle ──────────────────────────────────────────────────────────────
  async startFresh(): Promise<void> {
    await this.startAt(this.cart.entry.room);
  }

  // Fresh play session starting in a specific room (used by New Note + per-room Test).
  async startAt(roomId: string): Promise<void> {
    this.runId++; // invalidate any in-flight narration from a prior session
    this.vars = structuredClone(this.cart.vars ?? {});
    this.player = this.makePlayer();
    this.worlds.clear();
    this.carried.clear();
    this.seq = 0;
    await this.enterRoom(this.cart.rooms[roomId] ? roomId : this.cart.entry.room);
  }

  restore(s: Snapshot): void {
    this.vars = s.vars;
    this.roomId = s.roomId;
    this.player = s.player;
    this.seq = s.seq ?? 0;
    this.worlds.clear();
    for (const [rid, list] of Object.entries(s.worlds)) {
      const m = new Map<string, Live>();
      for (const e of list) m.set(e.id, e);
      this.worlds.set(rid, m);
    }
    this.carried = new Map();
    for (const e of s.carried ?? []) this.carried.set(e.id, e);
    this.present.redraw();
    this.present.hud();
  }

  snapshot(): Snapshot {
    const worlds: Record<string, Live[]> = {};
    for (const [rid, m] of this.worlds) worlds[rid] = structuredClone([...m.values()]);
    return {
      vars: structuredClone(this.vars),
      roomId: this.roomId,
      player: structuredClone(this.player),
      worlds,
      carried: structuredClone([...this.carried.values()]),
      seq: this.seq,
    };
  }

  private makePlayer(): Live {
    const s = this.cart.entry.spawn;
    return {
      id: "player",
      components: {
        position: { x: s[0], y: s[1] },
        renderable: { glyph: "@", name: "you" },
        mortal: { hp: this.playerMaxHp, atk: 1, hostile: false },
        inventory: { items: [] },
      },
    };
  }

  // ── world access ────────────────────────────────────────────────────────────
  currentRoom(): Room | undefined {
    return this.cart.rooms[this.roomId];
  }

  private roomLive(rid: string): Map<string, Live> {
    let m = this.worlds.get(rid);
    if (!m) {
      m = new Map();
      const room = this.cart.rooms[rid];
      if (room) for (const e of room.entities) m.set(e.id, structuredClone(e) as Live);
      this.worlds.set(rid, m);
    }
    return m;
  }

  livingEntities(): Live[] {
    return [...this.roomLive(this.roomId).values()].filter((e) => !e.removed);
  }

  status(): { room: string; hp: number; maxHp: number; items: string[]; held?: string } {
    const m = this.player.components.mortal;
    return {
      room: this.currentRoom()?.id ?? this.roomId,
      hp: m?.hp ?? 0,
      maxHp: this.playerMaxHp,
      items: this.player.components.inventory?.items ?? [],
      held: this.player.components.inventory?.held,
    };
  }

  inventory(): Array<{ id: string; name: string; held: boolean }> {
    const inv = this.player.components.inventory;
    if (!inv) return [];
    return inv.items.map((id) => ({
      id,
      name: this.carried.get(id)?.components.renderable?.name ?? id,
      held: inv.held === id,
    }));
  }

  toggleHold(id: string): void {
    const inv = this.player.components.inventory;
    if (!inv) return;
    this.setHeld(inv.held === id ? undefined : id);
  }

  setHeld(id: string | undefined): void {
    const inv = this.player.components.inventory;
    if (!inv) return;
    inv.held = id;
    this.present.hud();
    this.present.redraw();
    this.change();
  }

  private heldEntity(): Live | undefined {
    const id = this.player.components.inventory?.held;
    return id ? this.carried.get(id) : undefined;
  }

  // Resolve a reference head to a live entity: self / player / target / held / id.
  private resolveHead(head: string, self: Live | undefined): Live | undefined {
    if (head === "self") return self;
    if (head === "player") return this.player;
    if (head === "target") return this.useTarget;
    if (head === "held") return this.heldEntity();
    return this.byId(head);
  }

  private byId(id: string): Live | undefined {
    if (id === "player") return this.player;
    return this.roomLive(this.roomId).get(id);
  }

  private entityAt(x: number, y: number): Live | undefined {
    for (const e of this.roomLive(this.roomId).values()) {
      if (e.removed) continue;
      const p = e.components.position;
      if (p && p.x === x && p.y === y) return e;
    }
    return undefined;
  }

  private tileSolid(room: Room, x: number, y: number): boolean {
    const row = room.tiles[y];
    if (row === undefined) return true;
    const g = row[x];
    if (g === undefined) return true;
    return !!room.legend[g]?.solid;
  }

  // A living creature blocks movement just like a wall — you bump it, you don't
  // glide onto it. Open doors and dead/removed entities do not block.
  private blocks(e: Live): boolean {
    if (e.removed) return false;
    const c = e.components;
    if (c.solid && !c.openable?.open) return true;
    if (c.mortal && c.mortal.hp > 0) return true;
    return false;
  }

  private walkable(x: number, y: number): boolean {
    const room = this.currentRoom();
    if (!room || this.tileSolid(room, x, y)) return false;
    const e = this.entityAt(x, y);
    return !(e && this.blocks(e));
  }

  // Breadth-first path from the player to (tx,ty) over walkable tiles.
  private pathTo(tx: number, ty: number): Array<{ x: number; y: number }> | null {
    const p = this.player.components.position;
    if (!p) return null;
    if (p.x === tx && p.y === ty) return [];
    const key = (x: number, y: number): string => `${x},${y}`;
    const start = key(p.x, p.y);
    const prev = new Map<string, string>();
    const seen = new Set<string>([start]);
    const queue: Array<[number, number]> = [[p.x, p.y]];
    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    while (queue.length) {
      const cur = queue.shift();
      if (!cur) break;
      for (const [dx, dy] of dirs) {
        const nx = cur[0] + dx;
        const ny = cur[1] + dy;
        const k = key(nx, ny);
        if (seen.has(k) || !this.walkable(nx, ny)) continue;
        seen.add(k);
        prev.set(k, key(cur[0], cur[1]));
        if (nx === tx && ny === ty) {
          const path: Array<{ x: number; y: number }> = [];
          let node: string | undefined = k;
          while (node && node !== start) {
            const parts = node.split(",");
            path.push({ x: Number(parts[0]), y: Number(parts[1]) });
            node = prev.get(node);
          }
          return path.reverse();
        }
        queue.push([nx, ny]);
      }
    }
    return null;
  }

  private async walkPath(path: Array<{ x: number; y: number }>): Promise<void> {
    for (const s of path) {
      const p = this.player.components.position;
      if (!p) break;
      const dx = s.x - p.x;
      const dy = s.y - p.y;
      if (Math.abs(dx) + Math.abs(dy) !== 1) break;
      await this.step(dx, dy);
      await this.delay(80);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  // ── input → movement ─────────────────────────────────────────────────────────
  // Tap a tile to walk there. Tap an occupied tile to walk adjacent and interact.
  async tapTile(x: number, y: number): Promise<void> {
    if (this.busy || this.walking) return;
    const p = this.player.components.position;
    if (!p) return;
    this.walking = true;
    try {
      const target = this.entityAt(x, y);
      if (target && !target.removed) {
        if (Math.abs(p.x - x) + Math.abs(p.y - y) === 1) {
          await this.step(x - p.x, y - p.y);
          return;
        }
        let best: { path: Array<{ x: number; y: number }>; fx: number; fy: number } | null = null;
        const around: Array<[number, number]> = [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ];
        for (const [nx, ny] of around) {
          if (!this.walkable(nx, ny)) continue;
          const path = this.pathTo(nx, ny);
          if (path && (!best || path.length < best.path.length)) best = { path, fx: nx, fy: ny };
        }
        if (best) {
          await this.walkPath(best.path);
          await this.step(x - best.fx, y - best.fy);
        }
        return;
      }
      const path = this.pathTo(x, y);
      if (path) await this.walkPath(path);
    } finally {
      this.walking = false;
      this.change();
    }
  }

  // A single directional step from the dpad or a swipe.
  async inputStep(dx: number, dy: number): Promise<void> {
    if (this.busy || this.walking) return;
    await this.step(dx, dy);
  }

  async step(dx: number, dy: number): Promise<void> {
    if (this.busy) return;
    const room = this.currentRoom();
    const p = this.player.components.position;
    if (!room || !p) return;
    const tx = p.x + dx;
    const ty = p.y + dy;

    if (this.tileSolid(room, tx, ty)) {
      this.present.shake(4);
      return;
    }
    const e = this.entityAt(tx, ty);
    if (e) {
      this.busy = true;
      try {
        if (this.heldEntity() && !e.removed) await this.useHeldOn(e);
        else await this.bump(e, tx, ty);
      } finally {
        this.busy = false;
      }
      this.change();
      return;
    }
    p.x = tx;
    p.y = ty;
    this.present.redraw();
    this.change();
  }

  private async bump(e: Live, tx: number, ty: number): Promise<void> {
    const hook = this.resolveHook(e, "onBump");
    if (hook) await this.runScript(hook, e);
    const interacted = hook !== undefined; // a script ran → this was an interaction, not a wall

    const portal = e.components.portal;
    if (portal?.link) {
      const dest = this.findPortal(portal.link);
      if (dest) {
        await this.teleportTo(dest);
        return;
      }
    }

    if (e.removed || !this.blocks(e)) {
      const exit = e.components.exit;
      if (exit && (!e.components.openable || e.components.openable.open)) {
        await this.enterRoom(exit.to);
        return;
      }
      const p = this.player.components.position;
      if (p) {
        p.x = tx;
        p.y = ty;
      }
      this.present.redraw();
    } else if (!interacted) {
      this.present.shake(3); // only "thunk" a solid thing that has no script
    }

    // hostile retaliation (script-driven combat, no separate system in v1)
    const em = e.components.mortal;
    if (!e.removed && em?.hostile) {
      const pm = this.player.components.mortal;
      const pp = this.player.components.position;
      if (pm && pp) {
        pm.hp -= em.atk;
        this.present.floatText(pp.x, pp.y, `-${em.atk}`, "var(--danger)");
        this.present.flash("player", "var(--danger)");
        this.present.shake(6);
        this.present.hud();
        if (pm.hp <= 0) {
          await this.present.line(
            "Narrator",
            "The world tilts and goes dark... you wake at the door.",
          );
          pm.hp = this.playerMaxHp;
          await this.enterRoom(this.cart.entry.room);
        }
      }
    }
  }

  // Primary / "use held": run the held item's onUse with $context="hand" and
  // `target` bound to the world entity. The scripting layer decides what happens
  // (key→door unlocks, etc.) — no authored verb table.
  private async useHeldOn(target: Live): Promise<void> {
    const held = this.heldEntity();
    if (!held) return;
    this.useTarget = target;
    this.vars.context = "hand";
    const script = held.hooks?.onUse;
    if (script) await this.runScript(script, held);
    else
      await this.present.line(
        "Narrator",
        `You try the ${held.components.renderable?.name ?? "item"}. Nothing happens.`,
      );
    delete this.vars.context;
    this.useTarget = undefined;
    this.setHeld(undefined);
  }

  private resolveHook(e: Live, hook: "onBump" | "onDeath" | "onTake"): string | undefined {
    const explicit = e.hooks?.[hook];
    if (explicit) return explicit;
    const c = e.components;
    if (hook === "onBump") {
      if (c.openable) return "OpenDoor";
      if (c.talks) return "Talk";
      if (c.portable) return "TakeItem";
      if (c.mortal?.hostile) return "Attack";
    }
    if (hook === "onDeath" && c.mortal) return "Die";
    return undefined;
  }

  private async enterRoom(id: string, quiet = false): Promise<void> {
    const room = this.cart.rooms[id];
    if (!room) return;
    this.roomId = id;
    this.roomLive(id);
    const arrival = this.findSpawn(room) ?? { x: 1, y: 1 };
    this.player.components.position = { ...arrival };
    this.present.redraw();
    this.present.hud();
    if (!quiet && room.onEnter) await this.runScript(room.onEnter, undefined);
  }

  private findSpawn(room: Room): { x: number; y: number } | undefined {
    for (let y = 0; y < room.tiles.length; y++) {
      const row = room.tiles[y];
      if (!row) continue;
      const x = row.indexOf("@");
      if (x >= 0) return { x, y };
    }
    return undefined;
  }

  // ── portals (linked doorways) ────────────────────────────────────────────────
  private findPortal(id: string): { roomId: string; ent: Live } | undefined {
    for (const roomId of Object.keys(this.cart.rooms)) {
      const ent = this.roomLive(roomId).get(id);
      if (ent && !ent.removed && ent.components.portal) return { roomId, ent };
    }
    return undefined;
  }

  private walkableNeighbor(x: number, y: number): { x: number; y: number } | undefined {
    for (const [dx, dy] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ] as Array<[number, number]>) {
      if (this.walkable(x + dx, y + dy)) return { x: x + dx, y: y + dy };
    }
    return undefined;
  }

  private async teleportTo(dest: { roomId: string; ent: Live }): Promise<void> {
    await this.enterRoom(dest.roomId, true);
    const p = dest.ent.components.position;
    if (p) this.player.components.position = { ...(this.walkableNeighbor(p.x, p.y) ?? p) };
    this.present.redraw();
    this.present.hud();
  }

  // ── script VM ────────────────────────────────────────────────────────────────
  private async runScript(titleOrRef: string, self: Live | undefined): Promise<void> {
    const script = this.cart.scripts[titleOrRef];
    if (!script) return;
    await this.runSteps(script.steps, self);
  }

  private async runSteps(steps: Step[], self: Live | undefined): Promise<void> {
    const rid = this.runId;
    for (const st of steps) {
      if (rid !== this.runId) return; // a new play session started — drop stale narration
      await this.runStep(st, self);
    }
  }

  private async runStep(st: Step, self: Live | undefined): Promise<void> {
    switch (st.kind) {
      case "line":
        await this.present.line(st.speaker, this.interp(st.text, self));
        return;
      case "command":
        await this.exec(st.command, st.args, self);
        return;
      case "if":
        if (this.cond(st.cond, self)) await this.runSteps(st.then, self);
        else if (st.else) await this.runSteps(st.else, self);
        return;
      case "choice": {
        const opts = st.options.filter((o) => !o.if || this.cond(o.if, self));
        if (opts.length === 0) return;
        const i = await this.present.choose(opts.map((o) => o.text));
        const chosen = opts[i];
        if (chosen) await this.runSteps(chosen.steps, self);
        return;
      }
    }
  }

  private async exec(command: string, args: string[], self: Live | undefined): Promise<void> {
    const a = (i: number): string => args[i] ?? "";
    switch (command) {
      case "set":
        this.assign(a(0), this.evalv(a(1), self), self);
        this.present.redraw();
        this.present.hud();
        return;
      case "damage": {
        const t = this.entityRef(a(0), self);
        const n = Number(this.evalv(a(1), self)) || 0;
        if (t?.components.mortal) {
          t.components.mortal.hp -= n;
          const p = t.components.position;
          if (p) this.present.floatText(p.x, p.y, `-${n}`, "var(--danger)");
          this.present.flash(t.id, "var(--danger)");
          this.present.shake(5);
          if (t.components.mortal.hp <= 0) await this.kill(t);
        }
        return;
      }
      case "give": {
        const it = this.entityRef(a(0), self);
        if (it) {
          this.player.components.inventory?.items.push(it.id);
          this.carried.set(it.id, it);
          it.removed = true;
          const p = it.components.position;
          if (p) this.present.floatText(p.x, p.y, "+", "var(--accent)");
          this.present.redraw();
          this.present.hud();
          const onTake = this.resolveHook(it, "onTake");
          if (onTake) await this.runScript(onTake, it);
        }
        return;
      }
      case "take": {
        const inv = this.player.components.inventory;
        if (inv) {
          const id = this.refId(a(0), self);
          const k = inv.items.indexOf(id);
          if (k >= 0) inv.items.splice(k, 1);
          this.present.hud();
        }
        return;
      }
      case "enter":
      case "goto": // alias — older content used "goto"
        await this.enterRoom(a(0));
        return;
      case "run":
        await this.runScript(String(this.evalv(a(0), self)), self);
        return;
      case "remove": {
        const e = this.entityRef(a(0), self);
        if (e) {
          e.removed = true;
          this.present.redraw();
        }
        return;
      }
      case "spawn": {
        const tid = String(this.evalv(a(0), self));
        const tmpl = this.cart.templates?.[tid];
        if (tmpl) {
          const clone = structuredClone(tmpl) as Live;
          clone.id = `${tid}#${++this.seq}`;
          const pos = this.evalv(a(1), self);
          if (pos && typeof pos === "object")
            clone.components.position = { ...(pos as { x: number; y: number }) };
          this.roomLive(this.roomId).set(clone.id, clone);
          this.present.redraw();
        }
        return;
      }
    }
  }

  private async kill(t: Live): Promise<void> {
    const onDeath = this.resolveHook(t, "onDeath");
    if (onDeath) await this.runScript(onDeath, t);
    t.removed = true;
    this.present.redraw();
  }

  // ── expression helpers ────────────────────────────────────────────────────────
  private interp(text: string, self: Live | undefined): string {
    return text.replace(/\{([^}]+)\}/g, (_m, p: string) => {
      const v = this.evalv(p.trim(), self);
      return v == null ? "" : String(v);
    });
  }

  private cond(exprIn: string, self: Live | undefined): boolean {
    let expr = exprIn.trim();
    let neg = false;
    if (expr.startsWith("!")) {
      neg = true;
      expr = expr.slice(1).trim();
    } else if (expr.startsWith("not ")) {
      neg = true;
      expr = expr.slice(4).trim();
    }
    const m = expr.match(/^(.+?)\s*(>=|<=|==|!=|>|<)\s*(.+)$/);
    let r: boolean;
    if (m) {
      const a = this.evalv((m[1] ?? "").trim(), self);
      const b = this.evalv((m[3] ?? "").trim(), self);
      r = this.compare(a, m[2] ?? "==", b);
    } else {
      r = this.truthy(this.evalv(expr, self));
    }
    return neg ? !r : r;
  }

  private compare(a: unknown, op: string, b: unknown): boolean {
    const na = Number(a);
    const nb = Number(b);
    const num = !Number.isNaN(na) && !Number.isNaN(nb);
    switch (op) {
      case ">":
        return num ? na > nb : String(a) > String(b);
      case "<":
        return num ? na < nb : String(a) < String(b);
      case ">=":
        return num ? na >= nb : String(a) >= String(b);
      case "<=":
        return num ? na <= nb : String(a) <= String(b);
      case "!=":
        return num ? na !== nb : a !== b;
      default:
        return num ? na === nb : a === b;
    }
  }

  private truthy(v: unknown): boolean {
    return v !== undefined && v !== null && v !== false && v !== 0 && v !== "";
  }

  private evalv(exprIn: string, self: Live | undefined): VarValue | undefined {
    const expr = exprIn.trim();
    const am = expr.match(/^(.+?)\s([+\-*])\s(.+)$/);
    if (am) {
      const a = Number(this.evalv(am[1] ?? "", self));
      const b = Number(this.evalv(am[3] ?? "", self));
      if (am[2] === "+") return a + b;
      if (am[2] === "-") return a - b;
      return a * b;
    }
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
    if (expr === "true") return true;
    if (expr === "false") return false;
    if (/^".*"$/.test(expr) || /^'.*'$/.test(expr)) return expr.slice(1, -1);
    if (expr.startsWith("$")) return this.vars[expr.slice(1)];
    return this.pathGet(expr.split("."), self) as VarValue | undefined;
  }

  private pathGet(parts: string[], self: Live | undefined): unknown {
    const head = parts[0] ?? "";
    const ent = this.resolveHead(head, self);
    if (!ent) return parts.length === 1 ? head : undefined;
    if (parts.length === 1) return ent.id;
    const seg1 = parts[1] ?? "";
    let cur: unknown;
    if (seg1 === "id") cur = ent.id;
    else if (seg1 === "position") cur = ent.components.position;
    else cur = (ent.components as Dict)[seg1];
    for (let i = 2; i < parts.length; i++) {
      if (cur == null) return undefined;
      cur = (cur as Dict)[parts[i] ?? ""];
    }
    return cur;
  }

  private assign(target: string, value: VarValue | undefined, self: Live | undefined): void {
    if (target.startsWith("$")) {
      if (value !== undefined) this.vars[target.slice(1)] = value;
      return;
    }
    const parts = target.split(".");
    const head = parts[0] ?? "";
    const ent = this.resolveHead(head, self);
    if (!ent || parts.length < 2) return;
    const comps = ent.components as Dict;
    if (parts.length === 2) {
      comps[parts[1] ?? ""] = value;
      return;
    }
    let obj = comps[parts[1] ?? ""] as Dict | undefined;
    for (let i = 2; i < parts.length - 1; i++) {
      if (!obj) return;
      obj = obj[parts[i] ?? ""] as Dict | undefined;
    }
    if (obj) obj[parts[parts.length - 1] ?? ""] = value;
  }

  private entityRef(ref: string, self: Live | undefined): Live | undefined {
    const direct = this.resolveHead(ref, self);
    if (direct) return direct;
    const v = this.evalv(ref, self);
    if (typeof v === "string") return this.byId(v);
    return undefined;
  }

  private refId(ref: string, self: Live | undefined): string {
    const e = this.entityRef(ref, self);
    if (e) return e.id;
    const v = this.evalv(ref, self);
    return typeof v === "string" ? v : ref;
  }

  private change(): void {
    this.onChange?.();
  }
}
