import "./style.css";
import type { Cartridge } from "@tapestry/schema";
import { Game, type Presenter, type Snapshot } from "./game.ts";
import { LogView } from "./logview.ts";
import { MapView } from "./mapview.ts";
import { loadSession, saveSession } from "./persist.ts";
import { RoomEditor } from "./roomedit.ts";
import { ScriptEditor } from "./scriptedit.ts";
import { Store } from "./store.ts";

declare const __BUILD__: string; // injected by vite (git short hash)

// The service worker is registered automatically by vite-plugin-pwa
// (registerType: "autoUpdate", injectRegister: "auto").

const app = el<HTMLDivElement>("#app");
app.innerHTML = `
  <div class="panel active" data-panel="play">
    <div class="map-wrap">
      <canvas class="map"></canvas>
      <div class="hud">
        <span class="chip" id="hud-room"></span>
        <span class="chip" id="hud-hp"></span>
        <span class="chip" id="hud-keys"></span>
      </div>
      <div class="inv" id="inv" hidden></div>
      <button class="dpad-toggle" id="dpad-toggle" aria-label="Toggle dpad">⊕</button>
      <div class="dpad" id="dpad" hidden>
        <button class="dbtn up" data-dir="up">▲</button>
        <button class="dbtn left" data-dir="left">◀</button>
        <button class="dbtn right" data-dir="right">▶</button>
        <button class="dbtn down" data-dir="down">▼</button>
      </div>
    </div>
    <div class="log" id="log"></div>
  </div>
  <div class="panel" data-panel="rooms"><div class="pad" id="rooms"></div></div>
  <div class="panel" data-panel="scripts"><div class="pad" id="scripts"></div></div>
  <div class="panel" data-panel="project"><div class="pad" id="project"></div></div>
  <nav class="tabbar">
    <button class="tab active" data-tab="play"><span class="ico">▶</span>Play</button>
    <button class="tab" data-tab="rooms"><span class="ico">▦</span>Rooms</button>
    <button class="tab" data-tab="scripts"><span class="ico">✎</span>Scripts</button>
    <button class="tab" data-tab="project"><span class="ico">⋯</span>Project</button>
  </nav>
  <div class="toast" id="toast"></div>
  <div class="build" id="build"></div>
`;

const store = Store.fresh();
let cart: Cartridge = store.cart;
let game: Game;
let gameVersion = -1;
let map: MapView;
let currentTab = "play";
const log = new LogView(el("#log"));

const presenter: Presenter = {
  line: (s, t) => log.line(s, t),
  choose: (o) => log.choose(o),
  flash: (id, c) => map.flash(id, c),
  floatText: (x, y, t, c) => map.floatText(x, y, t, c),
  shake: (m) => map.shake(m),
  redraw: () => map.requestDraw(),
  hud: () => renderHud(),
};

map = new MapView(
  el<HTMLCanvasElement>(".map"),
  () => game,
  (x, y) => void game.tapTile(x, y),
  (dx, dy) => void game.inputStep(dx, dy),
);

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSaveSession(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveSession(game.snapshot()), 400);
}
function buildGame(): void {
  game = new Game(store.cart, presenter);
  game.onChange = scheduleSaveSession;
  gameVersion = store.version;
}
async function testFromStart(roomId?: string): Promise<void> {
  buildGame();
  log.clear();
  await (roomId ? game.startAt(roomId) : game.startFresh());
  renderHud();
  selectTab("play");
}
buildGame();

const roomEditor = new RoomEditor(store, (roomId) => void testFromStart(roomId));
el("#rooms").replaceChildren(roomEditor.root);

const scriptEditor = new ScriptEditor(store, (roomId, entityId) => {
  roomEditor.focus(roomId, entityId);
  selectTab("rooms");
});
el("#scripts").replaceChildren(scriptEditor.root);

store.subscribe(() => {
  cart = store.cart;
  if (currentTab === "project") renderProject();
});

// ── tabs ──────────────────────────────────────────────────────────────────────
for (const t of document.querySelectorAll<HTMLButtonElement>(".tab")) {
  t.addEventListener("click", () => selectTab(t.dataset.tab ?? "play"));
}

// ── dpad (toggleable); swipe + tap-to-path are wired through MapView ────────────
const DPAD_DIRS: Record<string, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};
for (const b of document.querySelectorAll<HTMLButtonElement>(".dbtn")) {
  b.addEventListener("click", () => {
    const d = DPAD_DIRS[b.dataset.dir ?? ""];
    if (d) void game.inputStep(d[0], d[1]);
  });
}
const dpad = el("#dpad");
dpad.hidden = localStorage.getItem("tapestry:dpad") !== "1";
el("#dpad-toggle").addEventListener("click", () => {
  dpad.hidden = !dpad.hidden;
  localStorage.setItem("tapestry:dpad", dpad.hidden ? "0" : "1");
});
function selectTab(name: string): void {
  currentTab = name;
  for (const x of document.querySelectorAll<HTMLElement>(".tab"))
    x.classList.toggle("active", x.dataset.tab === name);
  for (const p of document.querySelectorAll<HTMLElement>(".panel"))
    p.classList.toggle("active", p.dataset.panel === name);
  if (name === "play" && gameVersion !== store.version) void testFromStart();
  if (name === "project") renderProject();
}

// ── HUD ───────────────────────────────────────────────────────────────────────
function renderHud(): void {
  const s = game.status();
  el("#hud-room").textContent = s.room;
  el("#hud-hp").textContent =
    `${"♥".repeat(Math.max(0, s.hp))}${"·".repeat(Math.max(0, s.maxHp - s.hp))}`;
  el("#hud-keys").textContent = `⌸ ${s.items.length}`;
  renderInv();
}

function renderInv(): void {
  const host = el("#inv");
  const items = game.inventory();
  host.hidden = items.length === 0;
  host.replaceChildren();
  for (const it of items) {
    const b = document.createElement("button");
    b.className = `inv-chip${it.held ? " on" : ""}`;
    b.textContent = `${it.held ? "✋ " : ""}${it.name}`;
    b.addEventListener("click", () => game.toggleHold(it.id));
    host.append(b);
  }
}

// The Rooms tab is a live RoomEditor mounted above; no render function needed.

// The Scripts tab is a live ScriptEditor mounted above.

// ── Project (export / import / restart) ────────────────────────────────────────
function renderProject(): void {
  const p = el("#project");
  p.innerHTML = `
    <h2>PROJECT — ${esc(cart.title)}</h2>
    <button class="btn accent" id="p-export">Share / export</button>
    <button class="btn" id="p-copy">Copy JSON</button>
    <button class="btn" id="p-view">View JSON</button>
    <button class="btn" id="p-import">Import</button>
    <button class="btn" id="p-restart">Restart playtest</button>
    <textarea id="json-view" class="json-ta" rows="12" readonly hidden></textarea>
    <p class="muted">Autosaves on device. Copy/View JSON is a no-permissions export of last resort.</p>
    <h2>SETTINGS</h2>
    <label class="row toggle"><input type="checkbox" id="s-hints" /> <span>Show help hints</span></label>
    <h2>HELP</h2>
    <button class="btn" id="p-yarn">Yarn cheatsheet</button>
    <div id="yarn-help"></div>`;
  el("#p-export").addEventListener("click", () => void exportCartridge());
  el("#p-copy").addEventListener("click", () => void copyJson());
  el("#p-view").addEventListener("click", () => {
    const ta = el<HTMLTextAreaElement>("#json-view");
    ta.value = JSON.stringify(cart, null, 2);
    ta.hidden = !ta.hidden;
  });
  el("#p-import").addEventListener("click", importCartridge);
  el("#p-restart").addEventListener("click", () => void restart());
  const hints = el<HTMLInputElement>("#s-hints");
  hints.checked = localStorage.getItem("tapestry:hints") !== "0";
  hints.addEventListener("change", () => {
    localStorage.setItem("tapestry:hints", hints.checked ? "1" : "0");
    applyHints();
  });
  el("#p-yarn").addEventListener("click", () => {
    const h = el("#yarn-help");
    h.innerHTML = h.innerHTML ? "" : YARN_HELP;
  });
}

async function copyJson(): Promise<void> {
  const json = JSON.stringify(cart, null, 2);
  try {
    await navigator.clipboard.writeText(json);
    toast("Copied to clipboard", "The whole cartridge JSON is on your clipboard.");
  } catch {
    const ta = el<HTMLTextAreaElement>("#json-view");
    ta.value = json;
    ta.hidden = false;
    ta.focus();
    ta.select();
    toast("Clipboard blocked", "Showing the JSON below — long-press to select all, then copy.");
  }
}

function applyHints(): void {
  document.body.classList.toggle("hints-off", localStorage.getItem("tapestry:hints") === "0");
}

const YARN_HELP = `<pre class="ascii">Speaker: text          a line of dialogue
text                   narration (no speaker)
-> choice              a player choice
-> choice &lt;&lt;if $x&gt;&gt;    choice shown only if $x is truthy
&lt;&lt;set $flag = true&gt;&gt;   set a variable / quest flag
&lt;&lt;set target.openable.locked = false&gt;&gt;
&lt;&lt;if $x&gt;&gt; … &lt;&lt;else&gt;&gt; … &lt;&lt;endif&gt;&gt;   branch
&lt;&lt;run OtherScript&gt;&gt;    call another script
&lt;&lt;damage self 1&gt;&gt;  &lt;&lt;give self&gt;&gt;  &lt;&lt;goto cellar&gt;&gt;

refs:  self · player · target · held · an entity id
$name = a variable    {self.renderable.name} = inline value

This is a Yarn subset. Full language: docs.yarnspinner.dev</pre>`;

async function exportCartridge(): Promise<void> {
  const json = JSON.stringify(cart, null, 2);
  const file = new File([json], `${cart.id}.json`, { type: "application/json" });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: cart.title });
      return;
    } catch {
      /* user cancelled — fall through to download */
    }
  }
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${cart.id}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast("Exported", "Saved the cartridge JSON — attach it to an email to share.");
}

function importCartridge(): void {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = "application/json,.json";
  inp.addEventListener("change", async () => {
    const f = inp.files?.[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text()) as Partial<Cartridge>;
      if (data.schemaVersion !== 1 || !data.rooms) {
        toast("That file isn't a v1 cartridge", "Expected schemaVersion 1 and a rooms map.", {
          label: "Pick another file",
          action: importCartridge,
        });
        return;
      }
      store.replace(data as Cartridge);
      await testFromStart();
      void saveSession(game.snapshot());
    } catch {
      toast("Couldn't read that file", "It wasn't valid JSON.", {
        label: "Try again",
        action: importCartridge,
      });
    }
  });
  inp.click();
}

async function restart(): Promise<void> {
  log.clear();
  await game.startFresh();
  renderHud();
  void saveSession(game.snapshot());
  selectTab("play");
  toast("Playtest restarted", "Back to the entry room with fresh state.");
}

// ── fail-forward toast ─────────────────────────────────────────────────────────
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(
  problem: string,
  because: string,
  fix?: { label: string; action: () => void },
): void {
  const t = el("#toast");
  t.innerHTML =
    `<div><strong>${esc(problem)}</strong></div><div class="muted">${esc(because)}</div>` +
    (fix
      ? `<div class="fix"><button class="btn accent" id="toast-fix">${esc(fix.label)}</button></div>`
      : "");
  const dismiss = (): void => t.classList.remove("show", "actionable");
  t.classList.add("show");
  t.classList.toggle("actionable", !!fix);
  t.onclick = dismiss; // tap anywhere on the toast to dismiss
  if (fix)
    el("#toast-fix").addEventListener("click", (e) => {
      e.stopPropagation();
      dismiss();
      fix.action();
    });
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(dismiss, fix ? 8000 : 3000);
}

// ── boot ────────────────────────────────────────────────────────────────────────
async function boot(): Promise<void> {
  await store.hydrate();
  cart = store.cart;
  buildGame();
  const saved = await loadSession<Snapshot>();
  if (saved) {
    try {
      game.restore(saved);
    } catch {
      await game.startFresh();
    }
  } else {
    await game.startFresh();
  }
  renderHud();
}
applyHints();
el("#build").textContent = `build ${__BUILD__}`;
void boot();

// ── tiny DOM helpers ─────────────────────────────────────────────────────────────
function el<T extends Element = HTMLElement>(sel: string): T {
  const n = document.querySelector<T>(sel);
  if (!n) throw new Error(`missing element: ${sel}`);
  return n;
}
function esc(s: string): string {
  return s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
  );
}
