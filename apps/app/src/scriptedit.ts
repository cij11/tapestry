import type { Cartridge, Step } from "@tapestry/schema";
import { blocksView, collectVocab } from "./blockedit.ts";
import type { Store } from "./store.ts";
import { parse, serialize, YarnError } from "./yarn.ts";

// The dialogue half: a compact grouped/searchable browser (no giant picker),
// then a Yarn text editor with a live styled preview, fail-forward parse errors,
// insert helpers, and an "Affects" strip that jumps to the entities/rooms that
// use the script.

const STDLIB = new Set(["OpenDoor", "TakeItem", "Talk", "Attack", "Die"]);

export class ScriptEditor {
  readonly root = document.createElement("div");
  private sel: string | null = null;
  private query = "";
  private help = false;
  private mode: "blocks" | "yarn" = "blocks";

  constructor(
    private store: Store,
    private onJump: (roomId: string, entityId?: string) => void,
  ) {
    this.root.className = "editor";
    store.subscribe(() => {
      if (this.sel && !this.store.cart.scripts[this.sel]) this.sel = null;
      this.render();
    });
    this.render();
  }

  private cart(): Cartridge {
    return this.store.cart;
  }

  private render(): void {
    this.root.replaceChildren(this.sel ? this.editorView(this.sel) : this.browserView());
  }

  // ── browser ─────────────────────────────────────────────────────────────────
  private browserView(): HTMLElement {
    const wrap = div("");
    const bar = div("bar");
    const search = document.createElement("input");
    search.className = "sel";
    search.placeholder = "Search scripts…";
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.repaintList(list);
    });
    bar.append(
      search,
      btn("＋ New", () => this.newScript()),
      btn("? Yarn", () => {
        this.help = !this.help;
        this.render();
      }),
    );
    const list = div("script-list");
    this.repaintList(list);
    wrap.append(bar);
    if (this.help) wrap.append(helpPanel());
    wrap.append(list);
    return wrap;
  }

  private repaintList(list: HTMLElement): void {
    list.replaceChildren();
    const q = this.query.toLowerCase();
    const groups: Array<[string, (t: string) => boolean]> = [
      ["Room narration", (t) => t in this.cart().rooms],
      ["Standard", (t) => STDLIB.has(t)],
      ["Dialogue & encounters", (t) => !(t in this.cart().rooms) && !STDLIB.has(t)],
    ];
    const titles = Object.keys(this.cart().scripts).filter((t) => t.toLowerCase().includes(q));
    for (const [label, test] of groups) {
      const members = titles.filter(test);
      if (!members.length) continue;
      list.append(groupLabel(label));
      for (const t of members)
        list.append(
          btn(
            t,
            () => {
              this.sel = t;
              this.render();
            },
            false,
            "list-item",
          ),
        );
    }
    if (!titles.length) list.append(hint("No scripts match."));
  }

  private newScript(): void {
    const name = globalThis.prompt("New script name")?.trim();
    if (!name) return;
    if (this.cart().scripts[name]) {
      this.sel = name;
      this.render();
      return;
    }
    this.store.edit(() => {
      this.cart().scripts[name] = { title: name, steps: [] };
    });
    this.sel = name;
    this.render();
  }

  // ── editor ──────────────────────────────────────────────────────────────────
  private editorView(title: string): HTMLElement {
    const script = this.cart().scripts[title];
    const wrap = div("");
    const bar = div("bar");
    bar.append(
      btn("← Scripts", () => {
        this.sel = null;
        this.render();
      }),
      rowLabel(title),
      btn(this.mode === "blocks" ? "</> Yarn" : "▦ Blocks", () => {
        this.mode = this.mode === "blocks" ? "yarn" : "blocks";
        this.render();
      }),
    );
    wrap.append(bar);
    if (!script) return wrap;

    // Affects strip
    const refs = affects(this.cart(), title);
    if (refs.length) {
      const strip = div("affects");
      strip.append(tag("used by"));
      for (const r of refs)
        strip.append(btn(r.label, () => this.onJump(r.roomId, r.entityId), false, "chip-btn"));
      wrap.append(strip);
    }

    if (this.mode === "blocks") {
      wrap.append(blocksView(script, this.store, collectVocab(this.cart())));
      return wrap;
    }

    const err = div("yarn-err");
    const preview = div("preview-box");
    const ta = document.createElement("textarea");
    ta.className = "yarn-ta";
    ta.spellcheck = false;
    ta.value = serialize(script);
    ta.rows = Math.max(4, ta.value.split("\n").length + 1);

    const refresh = (): Step[] | null => {
      try {
        const steps = parse(ta.value);
        err.textContent = "";
        err.classList.remove("show");
        renderPreview(steps, preview);
        return steps;
      } catch (e) {
        const msg = e instanceof YarnError ? `Line ${e.line}: ${e.message}` : "Parse error";
        err.textContent = `⚠ ${msg}`;
        err.classList.add("show");
        return null;
      }
    };
    const persist = (): void => {
      const steps = refresh();
      if (steps) {
        script.steps = steps;
        this.store.saveOnly(); // persist WITHOUT re-rendering (keeps the textarea alive)
      }
    };
    ta.addEventListener("focus", () => this.store.begin()); // one undo entry per edit
    ta.addEventListener("input", () => {
      ta.rows = Math.max(4, ta.value.split("\n").length + 1);
      refresh();
    });
    ta.addEventListener("change", persist);

    const inserts = div("bar wrap");
    inserts.append(
      insertBtn(ta, "＋ Line", "Speaker: text\n", persist),
      insertBtn(ta, "＋ Choice", "-> option\n  \n", persist),
      insertBtn(ta, "＋ Command", "<<set $flag = true>>\n", persist),
      insertBtn(ta, "＋ If", "<<if $flag>>\n  \n<<endif>>\n", persist),
    );

    wrap.append(ta, inserts, err, groupLabel("preview"), preview);
    refresh();
    return wrap;
  }
}

// ── preview rendering ─────────────────────────────────────────────────────────
function renderPreview(steps: Step[], host: HTMLElement): void {
  host.replaceChildren();
  host.append(...previewNodes(steps));
}
function previewNodes(steps: Step[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const st of steps) {
    if (st.kind === "line") {
      const d = div(st.speaker && st.speaker !== "Narrator" ? "pv-line" : "pv-line pv-narr");
      if (st.speaker && st.speaker !== "Narrator") {
        const s = document.createElement("span");
        s.className = "pv-speaker";
        s.textContent = `${st.speaker}: `;
        d.append(s);
      }
      d.append(document.createTextNode(st.text));
      out.push(d);
    } else if (st.kind === "command") {
      const d = div("pv-cmd");
      d.textContent = `⚙ ${st.command} ${st.args.join(" ")}`;
      out.push(d);
    } else if (st.kind === "if") {
      out.push(labelled(`if ${st.cond}`, previewNodes(st.then)));
      if (st.else) out.push(labelled("else", previewNodes(st.else)));
    } else {
      for (const o of st.options) {
        const d = div("pv-opt");
        d.textContent = `▸ ${o.text}${o.if ? `  ·  ${o.if}` : ""}`;
        out.push(d);
        const nest = div("pv-nest");
        nest.append(...previewNodes(o.steps));
        out.push(nest);
      }
    }
  }
  return out;
}
function labelled(label: string, children: HTMLElement[]): HTMLElement {
  const d = div("pv-if");
  const l = div("pv-iflabel");
  l.textContent = label;
  const nest = div("pv-nest");
  nest.append(...children);
  d.append(l, nest);
  return d;
}

function affects(
  cart: Cartridge,
  title: string,
): Array<{ label: string; roomId: string; entityId?: string }> {
  const out: Array<{ label: string; roomId: string; entityId?: string }> = [];
  for (const [rid, room] of Object.entries(cart.rooms)) {
    if (room.onEnter === title) out.push({ label: `room ${rid}`, roomId: rid });
    for (const e of room.entities) {
      const h = e.hooks ?? {};
      if (
        e.components.talks?.script === title ||
        h.onBump === title ||
        h.onTake === title ||
        h.onDeath === title
      )
        out.push({ label: e.id, roomId: rid, entityId: e.id });
    }
  }
  return out;
}

// ── tiny DOM builders ─────────────────────────────────────────────────────────
function helpPanel(): HTMLElement {
  const d = div("preview-box");
  d.innerHTML = `<div class="group-label">YARN CHEATSHEET</div><pre class="ascii">Speaker: text        a line
text                 narration
-&gt; choice            a player choice
-&gt; choice &lt;&lt;if $x&gt;&gt;  guarded choice
&lt;&lt;set $flag = true&gt;&gt;
&lt;&lt;if $x&gt;&gt; … &lt;&lt;else&gt;&gt; … &lt;&lt;endif&gt;&gt;
&lt;&lt;run Script&gt;&gt;  &lt;&lt;give self&gt;&gt;  &lt;&lt;goto room&gt;&gt;
refs: self · player · target · held · id
docs.yarnspinner.dev  (we support a subset)</pre>`;
  return d;
}
function div(cls: string): HTMLElement {
  const d = document.createElement("div");
  if (cls) d.className = cls;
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
function insertBtn(
  ta: HTMLTextAreaElement,
  label: string,
  snippet: string,
  after: () => void,
): HTMLButtonElement {
  return btn(label, () => {
    const at = ta.selectionStart ?? ta.value.length;
    ta.value = ta.value.slice(0, at) + snippet + ta.value.slice(at);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = at + snippet.length;
    ta.rows = Math.max(4, ta.value.split("\n").length + 1);
    after();
  });
}
function groupLabel(text: string): HTMLElement {
  const h = div("group-label");
  h.textContent = text.toUpperCase();
  return h;
}
function rowLabel(text: string): HTMLElement {
  const h = div("prop-title");
  h.textContent = text;
  return h;
}
function tag(text: string): HTMLElement {
  const h = div("muted");
  h.textContent = text;
  return h;
}
function hint(text: string): HTMLElement {
  const p = document.createElement("p");
  p.className = "muted";
  p.textContent = text;
  return p;
}
