import "./style.css";
import type { Cartridge, Room, Script, Step } from "@tapestry/schema";
import { Game, type Presenter, type Snapshot } from "./game.ts";
import { LogView } from "./logview.ts";
import { MapView } from "./mapview.ts";
import { loadSession, saveSession } from "./persist.ts";
import { brassKey } from "./seed.ts";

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
`;

let cart: Cartridge = brassKey;
let game: Game;
let map: MapView;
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
function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveSession(game.snapshot()), 400);
}
function attach(c: Cartridge): void {
  cart = c;
  game = new Game(c, presenter);
  game.onChange = scheduleSave;
}
attach(brassKey);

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
  for (const x of document.querySelectorAll<HTMLElement>(".tab"))
    x.classList.toggle("active", x.dataset.tab === name);
  for (const p of document.querySelectorAll<HTMLElement>(".panel"))
    p.classList.toggle("active", p.dataset.panel === name);
  if (name === "rooms") renderRooms();
  if (name === "scripts") renderScripts();
  if (name === "project") renderProject();
}

// ── HUD ───────────────────────────────────────────────────────────────────────
function renderHud(): void {
  const s = game.status();
  el("#hud-room").textContent = s.room;
  el("#hud-hp").textContent =
    `${"♥".repeat(Math.max(0, s.hp))}${"·".repeat(Math.max(0, s.maxHp - s.hp))}`;
  el("#hud-keys").textContent = `⌸ ${s.items.length}`;
}

// ── Rooms (read-only inspector; editing is the next slice) ─────────────────────
function renderRooms(): void {
  const parts = ["<h2>ROOMS</h2>"];
  for (const [id, room] of Object.entries(cart.rooms)) {
    parts.push(`<div class="muted">${esc(id)} · ${room.width}×${room.height}</div>`);
    parts.push(`<pre class="ascii">${esc(overlay(room))}</pre>`);
  }
  parts.push(
    '<p class="muted">Tap-paint editing, add-room and link-room land in the next slice.</p>',
  );
  el("#rooms").innerHTML = parts.join("");
}
function overlay(room: Room): string {
  const grid = room.tiles.map((r) => r.split(""));
  for (const e of room.entities) {
    const p = e.components.position;
    const g = e.components.renderable?.glyph;
    if (!p || !g) continue;
    const row = grid[p.y];
    if (row) row[p.x] = g;
  }
  return grid.map((r) => r.join("")).join("\n");
}

// ── Scripts (read-only viewer) ─────────────────────────────────────────────────
function renderScripts(): void {
  const parts = ["<h2>SCRIPTS</h2>"];
  for (const title of Object.keys(cart.scripts))
    parts.push(`<button class="list-item" data-script="${esc(title)}">${esc(title)}</button>`);
  parts.push('<pre class="ascii" id="script-view" style="margin-top:12px"></pre>');
  const host = el("#scripts");
  host.innerHTML = parts.join("");
  for (const b of host.querySelectorAll<HTMLButtonElement>("[data-script]"))
    b.addEventListener("click", () => {
      const s = cart.scripts[b.dataset.script ?? ""];
      if (s) el("#script-view").textContent = renderScript(s);
    });
}
function renderScript(s: Script): string {
  const out: string[] = [];
  walk(s.steps, 0, out);
  return out.join("\n");
}
function walk(steps: Step[], depth: number, out: string[]): void {
  const pad = "  ".repeat(depth);
  for (const st of steps) {
    if (st.kind === "line") out.push(`${pad}${st.speaker ? `${st.speaker}: ` : ""}${st.text}`);
    else if (st.kind === "command") out.push(`${pad}<<${st.command} ${st.args.join(" ")}>>`);
    else if (st.kind === "if") {
      out.push(`${pad}if ${st.cond}:`);
      walk(st.then, depth + 1, out);
      if (st.else) {
        out.push(`${pad}else:`);
        walk(st.else, depth + 1, out);
      }
    } else if (st.kind === "choice") {
      for (const o of st.options) {
        out.push(`${pad}> ${o.text}${o.if ? ` [${o.if}]` : ""}`);
        walk(o.steps, depth + 1, out);
      }
    }
  }
}

// ── Project (export / import / restart) ────────────────────────────────────────
function renderProject(): void {
  el("#project").innerHTML = `
    <h2>PROJECT — ${esc(cart.title)}</h2>
    <button class="btn accent" id="p-export">Share / export JSON</button>
    <button class="btn" id="p-import">Import cartridge</button>
    <button class="btn" id="p-restart">Restart playtest</button>
    <p class="muted">Autosaves on device. Export is one JSON file — attach it to an email
    to back up or share. Nothing here uses any account or credential.</p>`;
  el("#p-export").addEventListener("click", () => void exportCartridge());
  el("#p-import").addEventListener("click", importCartridge);
  el("#p-restart").addEventListener("click", () => void restart());
}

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
      attach(data as Cartridge);
      log.clear();
      await game.startFresh();
      renderHud();
      void saveSession(game.snapshot());
      selectTab("play");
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
  t.classList.add("show");
  if (fix)
    el("#toast-fix").addEventListener("click", () => {
      t.classList.remove("show");
      fix.action();
    });
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), fix ? 8000 : 3500);
}

// ── boot ────────────────────────────────────────────────────────────────────────
async function boot(): Promise<void> {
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
