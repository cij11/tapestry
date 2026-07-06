import type { Cartridge, Script, Step } from "@tapestry/schema";
import type { Store } from "./store.ts";

// A Scratch-like block editor over Step[]. You compose blocks and drop in
// variables/refs from dropdowns + chips; the only free typing is prose (line
// text, choice labels). No Yarn syntax, no phone-keyboard fights.

const REFS = ["self", "player", "target", "held"];
const COMMANDS = ["set", "damage", "give", "take", "enter", "run", "remove"];
const OPS = [">", "<", ">=", "<=", "==", "!="];
const COMPONENT_FIELDS: Record<string, string[]> = {
  openable: ["open", "locked"],
  mortal: ["hp", "atk", "hostile"],
  flammable: ["burning", "fuel"],
  inventory: ["held"],
  exit: ["to"],
  portal: ["link"],
  renderable: ["glyph", "name"],
};

export interface Vocab {
  vars: string[]; // names without the $
  speakers: string[];
  refs: string[]; // self/player/target/held + entity ids
  rooms: string[];
  scripts: string[];
}

export function collectVocab(cart: Cartridge): Vocab {
  const vars = new Set<string>(Object.keys(cart.vars ?? {}));
  const speakers = new Set<string>();
  const entities = new Set<string>();
  for (const room of Object.values(cart.rooms)) for (const e of room.entities) entities.add(e.id);
  const grabVars = (s: string): void => {
    for (const m of s.matchAll(/\$([A-Za-z_]\w*)/g)) vars.add(m[1] ?? "");
  };
  const scan = (steps: Step[]): void => {
    for (const st of steps) {
      if (st.kind === "line") {
        if (st.speaker) speakers.add(st.speaker);
      } else if (st.kind === "command") {
        for (const a of st.args) grabVars(a);
      } else if (st.kind === "if") {
        grabVars(st.cond);
        scan(st.then);
        if (st.else) scan(st.else);
      } else {
        for (const o of st.options) {
          if (o.if) grabVars(o.if);
          scan(o.steps);
        }
      }
    }
  };
  for (const s of Object.values(cart.scripts)) scan(s.steps);
  vars.delete("");
  return {
    vars: [...vars].sort(),
    speakers: ["Narrator", ...[...speakers].filter((s) => s !== "Narrator").sort()],
    refs: [...REFS, ...[...entities].sort()],
    rooms: Object.keys(cart.rooms),
    scripts: Object.keys(cart.scripts),
  };
}

// ── top-level ────────────────────────────────────────────────────────────────
export function blocksView(script: Script, store: Store, vocab: Vocab): HTMLElement {
  const root = div("blocks");
  root.append(blockList(script.steps, store, vocab), varPalette(store, vocab));
  return root;
}

function blockList(steps: Step[], store: Store, vocab: Vocab): HTMLElement {
  const box = div("blocklist");
  steps.forEach((st, i) => {
    box.append(blockCard(st, steps, i, store, vocab));
  });
  box.append(addBar(steps, store, vocab));
  enableDrag(box, steps, store);
  return box;
}

function addBar(steps: Step[], store: Store, vocab: Vocab): HTMLElement {
  const bar = div("addbar");
  const add = (label: string, make: () => Step): void => {
    bar.append(btn(label, () => store.edit(() => steps.push(make()))));
  };
  const firstVar = vocab.vars[0] ? `$${vocab.vars[0]}` : "$flag";
  add("+ Line", () => ({ kind: "line", speaker: "Narrator", text: "" }));
  add("+ Set", () => ({ kind: "command", command: "set", args: [firstVar, "true"] }));
  add("+ Give", () => ({ kind: "command", command: "give", args: [vocab.refs[0] ?? "self"] }));
  add("+ Enter", () => ({ kind: "command", command: "enter", args: [vocab.rooms[0] ?? ""] }));
  add("+ If", () => ({ kind: "if", cond: firstVar, then: [] }));
  add("+ Choice", () => ({ kind: "choice", options: [{ text: "option", steps: [] }] }));
  return bar;
}

function blockCard(st: Step, parent: Step[], i: number, store: Store, vocab: Vocab): HTMLElement {
  const card = div(`block block-${st.kind}`);
  if (st.kind === "line") card.append(lineBody(st, parent, i, store, vocab));
  else if (st.kind === "command") card.append(commandBody(st, parent, i, store, vocab));
  else if (st.kind === "if") card.append(ifBody(st, parent, i, store, vocab));
  else card.append(choiceBody(st, parent, i, store, vocab));
  return card;
}

// Inline grip + ↑ ↓ ✕ cluster, pushed to the right of a row.
function controls(parent: Step[], i: number, store: Store): HTMLElement {
  const c = div("ctl");
  const grip = document.createElement("span");
  grip.className = "grip";
  grip.textContent = "⠿";
  grip.title = "drag to reorder";
  c.append(
    grip,
    iconBtn("↑", () => {
      if (i > 0) store.edit(() => swap(parent, i, i - 1));
    }),
    iconBtn("↓", () => {
      if (i < parent.length - 1) store.edit(() => swap(parent, i, i + 1));
    }),
    iconBtn("✕", () => store.edit(() => parent.splice(i, 1))),
  );
  return c;
}

// Touch-friendly drag reordering of the direct .block children of a list.
function enableDrag(box: HTMLElement, steps: Step[], store: Store): void {
  const cards = (): HTMLElement[] =>
    [...box.children].filter(
      (c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains("block"),
    );
  let dragging: HTMLElement | null = null;
  let startIndex = -1;

  box.addEventListener("pointerdown", (e) => {
    const grip = (e.target as HTMLElement).closest(".grip");
    const card = grip?.closest(".block") as HTMLElement | null;
    if (!grip || !card || card.parentElement !== box) return;
    dragging = card;
    startIndex = cards().indexOf(card);
    card.classList.add("dragging");
    grip.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  box.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    e.preventDefault();
    const y = e.clientY;
    let target: HTMLElement | null = null;
    for (const sib of cards()) {
      if (sib === dragging) continue;
      const r = sib.getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        target = sib;
        break;
      }
    }
    box.insertBefore(dragging, target ?? box.querySelector(".addbar"));
  });

  const end = (): void => {
    if (!dragging) return;
    dragging.classList.remove("dragging");
    const finalIndex = cards().indexOf(dragging);
    dragging = null;
    if (finalIndex >= 0 && finalIndex !== startIndex) {
      store.edit(() => {
        const moved = steps.splice(startIndex, 1)[0];
        if (moved) steps.splice(finalIndex, 0, moved);
      });
    }
  };
  box.addEventListener("pointerup", end);
  box.addEventListener("pointercancel", end);
}

// ── line ─────────────────────────────────────────────────────────────────────
function lineBody(
  st: { speaker?: string; text: string },
  parent: Step[],
  i: number,
  store: Store,
  vocab: Vocab,
): HTMLElement {
  const row = div("block-row");
  row.append(
    speakerPick(st.speaker ?? "Narrator", store, vocab, (v) => {
      st.speaker = v;
    }),
    yt(":"),
    textField(st.text, store, (v) => (st.text = v), "grow"),
    controls(parent, i, store),
  );
  return row;
}

// ── command ──────────────────────────────────────────────────────────────────
function commandBody(
  st: { command: string; args: string[] },
  parent: Step[],
  i: number,
  store: Store,
  vocab: Vocab,
): HTMLElement {
  const row = div("block-row wrapblock");
  row.append(
    yt("<<"),
    pick(COMMANDS, st.command, (v) =>
      store.edit(() => {
        st.command = v;
        st.args = defaultArgs(v, vocab);
      }),
    ),
  );
  for (const w of argWidgets(st, store, vocab)) row.append(w);
  row.append(yt(">>"), controls(parent, i, store));
  return row;
}

function defaultArgs(command: string, vocab: Vocab): string[] {
  const v = vocab.vars[0] ? `$${vocab.vars[0]}` : "$flag";
  switch (command) {
    case "set":
      return [v, "true"];
    case "damage":
      return ["self", "1"];
    case "enter":
    case "goto":
      return [vocab.rooms[0] ?? ""];
    case "run":
      return [vocab.scripts[0] ?? ""];
    default:
      return ["self"];
  }
}

function argWidgets(
  st: { command: string; args: string[] },
  store: Store,
  vocab: Vocab,
): HTMLElement[] {
  const set = (i: number, val: string): void => {
    st.args[i] = val;
  };
  switch (st.command) {
    case "set":
      return setWidgets(st, store, vocab);
    case "damage":
      return [
        pick(vocab.refs, st.args[0] ?? "self", (v) => store.edit(() => set(0, v))),
        textField(st.args[1] ?? "1", store, (v) => set(1, v), "num"),
      ];
    case "enter":
    case "goto":
      return [pick(vocab.rooms, st.args[0] ?? "", (v) => store.edit(() => set(0, v)))];
    case "run":
      return [pick(vocab.scripts, st.args[0] ?? "", (v) => store.edit(() => set(0, v)))];
    default:
      return [pick(vocab.refs, st.args[0] ?? "self", (v) => store.edit(() => set(0, v)))];
  }
}

// set is the star: choose a variable ($flag = value) OR an entity field
// (entity . component . field = value) — all dropdowns.
function setWidgets(
  st: { command: string; args: string[] },
  store: Store,
  vocab: Vocab,
): HTMLElement[] {
  const target = st.args[0] ?? "";
  const value = st.args[1] ?? "";
  const targetOptions = [...vocab.vars.map((v) => `$${v}`), ...vocab.refs];
  const out: HTMLElement[] = [];
  out.push(
    pick(targetOptions, target.startsWith("$") ? target : (target.split(".")[0] ?? ""), (v) =>
      store.edit(() => {
        st.args[0] = v.startsWith("$") ? v : `${v}.openable.locked`;
      }),
    ),
  );
  if (!target.startsWith("$")) {
    const parts = target.split(".");
    const comp = parts[1] ?? "openable";
    const field = parts[2] ?? COMPONENT_FIELDS[comp]?.[0] ?? "open";
    out.push(
      pick(Object.keys(COMPONENT_FIELDS), comp, (v) =>
        store.edit(() => {
          st.args[0] = `${parts[0]}.${v}.${COMPONENT_FIELDS[v]?.[0] ?? "open"}`;
        }),
      ),
    );
    out.push(
      pick(COMPONENT_FIELDS[comp] ?? [], field, (v) =>
        store.edit(() => {
          st.args[0] = `${parts[0]}.${comp}.${v}`;
        }),
      ),
    );
  }
  out.push(tag("="));
  out.push(
    valueSlot(value, vocab, (v) =>
      store.edit(() => {
        st.args[1] = v;
      }),
    ),
  );
  return out;
}

// ── if ───────────────────────────────────────────────────────────────────────
function ifBody(
  st: { cond: string; then: Step[]; else?: Step[] },
  parent: Step[],
  i: number,
  store: Store,
  vocab: Vocab,
): HTMLElement {
  const box = div("block-nest");
  const head = div("block-row wrapblock");
  head.append(
    yt("<<if"),
    condBuilder(st.cond, store, vocab, (v) => (st.cond = v)),
    yt(">>"),
    controls(parent, i, store),
  );
  box.append(head);
  box.append(blockList(st.then, store, vocab));
  if (st.else) {
    box.append(yt("<<else>>"));
    box.append(blockList(st.else, store, vocab));
  } else {
    box.append(btn("+ else", () => store.edit(() => (st.else = []))));
  }
  box.append(yt("<<endif>>"));
  return box;
}

// ── choice ─────────────────────────────────────────────────────────────────────
function choiceBody(
  st: { options: { text: string; if?: string; steps: Step[] }[] },
  parent: Step[],
  i: number,
  store: Store,
  vocab: Vocab,
): HTMLElement {
  const box = div("block-nest");
  const head = div("block-row");
  head.append(yt("◇ choice"), controls(parent, i, store));
  box.append(head);
  st.options.forEach((o, j) => {
    const opt = div("choice-opt");
    const orow = div("block-row");
    orow.append(
      yt("->"),
      textField(o.text, store, (v) => (o.text = v), "grow"),
      iconBtn("✕", () => store.edit(() => st.options.splice(j, 1))),
    );
    opt.append(orow);
    if (o.if !== undefined) {
      const guard = div("block-row wrapblock");
      guard.append(
        yt("<<if"),
        condBuilder(o.if, store, vocab, (v) => (o.if = v || undefined)),
        yt(">>"),
        iconBtn("✕", () => store.edit(() => (o.if = undefined))),
      );
      opt.append(guard);
    } else {
      opt.append(
        btn("+ if", () => store.edit(() => (o.if = vocab.vars[0] ? `$${vocab.vars[0]}` : "true"))),
      );
    }
    opt.append(blockList(o.steps, store, vocab));
    box.append(opt);
  });
  box.append(
    btn("+ option", () => store.edit(() => st.options.push({ text: "option", steps: [] }))),
  );
  return box;
}

// ── condition builder: [left][op][right] ────────────────────────────────────────
function condBuilder(
  cond: string,
  store: Store,
  vocab: Vocab,
  setter: (v: string) => void,
): HTMLElement {
  const m = cond.match(/^(.+?)\s*(>=|<=|==|!=|>|<)\s*(.+)$/);
  const s = {
    L: m ? (m[1] ?? "").trim() : cond.trim(),
    O: m ? (m[2] ?? "") : "",
    R: m ? (m[3] ?? "").trim() : "",
  };
  const apply = (): void => {
    store.edit(() => setter(s.O ? `${s.L} ${s.O} ${s.R || "0"}` : s.L));
  };
  const box = div("cond");
  box.append(
    valueSlot(s.L, vocab, (v) => {
      s.L = v;
      apply();
    }),
  );
  box.append(
    pick(["(true)", ...OPS], s.O || "(true)", (v) => {
      s.O = v === "(true)" ? "" : v;
      apply();
    }),
  );
  if (s.O)
    box.append(
      valueSlot(s.R, vocab, (v) => {
        s.R = v;
        apply();
      }),
    );
  return box;
}

// ── shared widgets ──────────────────────────────────────────────────────────────
// A value: pick true/false/a $variable from a dropdown, or "123…" to type a
// number/text/path. Compact — no repeated chip rows.
function valueSlot(value: string, vocab: Vocab, onSet: (v: string) => void): HTMLElement {
  const opts = ["true", "false", ...vocab.vars.map((v) => `$${v}`), "123…"];
  return pick(opts, value, (v) => {
    if (v === "123…") {
      const lit = globalThis.prompt("Value: a number, text, or $variable")?.trim();
      if (lit) onSet(lit);
      return;
    }
    onSet(v);
  });
}

function varPalette(store: Store, vocab: Vocab): HTMLElement {
  const bar = div("varbar");
  bar.append(tag("vars"));
  for (const v of vocab.vars) {
    const c = tag(`$${v}`);
    c.className = "chip-btn";
    bar.append(c);
  }
  bar.append(
    btn("+ new", () => {
      const name = globalThis.prompt("New variable name (letters/underscore)")?.trim();
      if (name && /^[A-Za-z_]\w*$/.test(name)) {
        store.edit(() => {
          store.cart.vars = store.cart.vars ?? {};
          store.cart.vars[name] = false;
        });
      }
    }),
  );
  return bar;
}

function speakerPick(
  value: string,
  store: Store,
  vocab: Vocab,
  setter: (v: string) => void,
): HTMLElement {
  const options = [...vocab.speakers, "＋ new…"];
  return pick(options, value, (v) => {
    if (v === "＋ new…") {
      const name = globalThis.prompt("Speaker name")?.trim();
      if (name) store.edit(() => setter(name));
      return;
    }
    store.edit(() => setter(v));
  });
}

// ── tiny DOM ─────────────────────────────────────────────────────────────────────
function div(cls: string): HTMLElement {
  const d = document.createElement("div");
  if (cls) d.className = cls;
  return d;
}
function tag(text: string): HTMLElement {
  const s = document.createElement("span");
  s.className = "blk-tag";
  s.textContent = text;
  return s;
}
// Yarn punctuation shown around the editable widgets, so blocks teach the syntax.
function yt(text: string): HTMLElement {
  const s = document.createElement("span");
  s.className = "yt";
  s.textContent = text;
  return s;
}
function btn(label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = "btn";
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
}
function iconBtn(label: string, onClick: () => void): HTMLButtonElement {
  const b = btn(label, onClick);
  b.className = "icon-btn";
  return b;
}
function pick(options: string[], value: string, onSet: (v: string) => void): HTMLSelectElement {
  const s = document.createElement("select");
  s.className = "blk-sel";
  const opts = options.includes(value) || value === "" ? options : [value, ...options];
  for (const o of opts) {
    const opt = document.createElement("option");
    opt.value = o;
    opt.textContent = o === "" ? "—" : o;
    if (o === value) opt.selected = true;
    s.append(opt);
  }
  s.addEventListener("change", () => onSet(s.value));
  return s;
}
function textField(
  value: string,
  store: Store,
  setter: (v: string) => void,
  cls = "",
): HTMLInputElement {
  const i = document.createElement("input");
  i.className = `blk-text ${cls}`.trim();
  i.value = value;
  i.addEventListener("focus", () => store.begin());
  i.addEventListener("input", () => {
    setter(i.value);
    store.saveOnly();
  });
  return i;
}
function swap(arr: Step[], a: number, b: number): void {
  const tmp = arr[a];
  const other = arr[b];
  if (tmp === undefined || other === undefined) return;
  arr[a] = other;
  arr[b] = tmp;
}
