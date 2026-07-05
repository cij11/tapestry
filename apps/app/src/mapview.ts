import type { Game, Live } from "./game.ts";

interface Float {
  x: number;
  y: number;
  text: string;
  color: string;
  born: number;
}

const FLOAT_MS = 850;

// Canvas ascii renderer with the juice: smooth player glide, screen shake,
// entity flash, and floating damage/pickup numbers. Time-based animation is
// fine here — determinism only constrains the sim, and there is no sim yet.
export class MapView {
  private ctx: CanvasRenderingContext2D;
  private getGame: () => Game;
  private playerPx: { x: number; y: number } | null = null;
  private shakeMag = 0;
  private flashes = new Map<string, number>();
  private floats: Float[] = [];
  private layout = { cell: 16, ox: 0, oy: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    getGame: () => Game,
    onTap: (x: number, y: number) => void,
    onSwipe: (dx: number, dy: number) => void,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");
    this.ctx = ctx;
    this.getGame = getGame;

    let dnX = 0;
    let dnY = 0;
    let dnCol = 0;
    let dnRow = 0;
    canvas.addEventListener("pointerdown", (e) => {
      dnX = e.clientX;
      dnY = e.clientY;
      const t = this.tileAt(e.clientX, e.clientY);
      dnCol = t.col;
      dnRow = t.row;
    });
    canvas.addEventListener("pointerup", (e) => {
      const dx = e.clientX - dnX;
      const dy = e.clientY - dnY;
      if (Math.hypot(dx, dy) > 26) {
        if (Math.abs(dx) > Math.abs(dy)) onSwipe(dx > 0 ? 1 : -1, 0);
        else onSwipe(0, dy > 0 ? 1 : -1);
      } else {
        onTap(dnCol, dnRow);
      }
    });

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas);
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  }

  private tileAt(clientX: number, clientY: number): { col: number; row: number } {
    const r = this.canvas.getBoundingClientRect();
    const px = (clientX - r.left) * (this.canvas.width / r.width);
    const py = (clientY - r.top) * (this.canvas.height / r.height);
    const { cell, ox, oy } = this.layout;
    return { col: Math.floor((px - ox) / cell), row: Math.floor((py - oy) / cell) };
  }

  private resize(): void {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    this.canvas.height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
  }

  requestDraw(): void {
    /* animation loop always runs; kept for Presenter symmetry */
  }

  flash(id: string, _color: string): void {
    this.flashes.set(id, performance.now() + 260);
  }

  floatText(x: number, y: number, text: string, color: string): void {
    this.floats.push({ x, y, text, color, born: performance.now() });
  }

  shake(mag: number): void {
    this.shakeMag = Math.max(this.shakeMag, mag);
  }

  private frame(now: number): void {
    this.draw(now);
    requestAnimationFrame((t) => this.frame(t));
  }

  private draw(now: number): void {
    const ctx = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);
    const game = this.getGame();
    const room = game.currentRoom();
    if (!room) return;

    const cols = room.width;
    const rows = room.height;
    const cell = Math.floor(Math.min(W / cols, H / rows));
    let ox = Math.floor((W - cell * cols) / 2);
    let oy = Math.floor((H - cell * rows) / 2);

    if (this.shakeMag > 0.3) {
      ox += Math.round(this.shakeMag * Math.sin(now / 18));
      oy += Math.round(this.shakeMag * Math.cos(now / 13));
      this.shakeMag *= 0.86;
    } else {
      this.shakeMag = 0;
    }
    this.layout = { cell, ox, oy };

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${Math.floor(cell * 0.82)}px ui-monospace, monospace`;

    // terrain
    for (let y = 0; y < rows; y++) {
      const line = room.tiles[y] ?? "";
      for (let x = 0; x < cols; x++) {
        const g = line[x] ?? " ";
        const cx = ox + x * cell + cell / 2;
        const cy = oy + y * cell + cell / 2;
        if (g === "#") {
          ctx.fillStyle = "#241f18";
          ctx.fillRect(ox + x * cell + 1, oy + y * cell + 1, cell - 2, cell - 2);
        } else if (g === "." || g === "@") {
          ctx.fillStyle = "#1c1813";
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(1, cell * 0.05), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // entities
    for (const e of game.livingEntities()) {
      const p = e.components.position;
      if (!p) continue;
      const cx = ox + p.x * cell + cell / 2;
      const cy = oy + p.y * cell + cell / 2;
      if ((this.flashes.get(e.id) ?? 0) > now) {
        ctx.fillStyle = "rgba(217,88,74,0.35)";
        ctx.fillRect(ox + p.x * cell, oy + p.y * cell, cell, cell);
      }
      ctx.fillStyle = colorFor(e);
      ctx.fillText(e.components.renderable?.glyph ?? "?", cx, cy);
    }

    // player (smooth glide)
    const pp = game.player.components.position;
    if (pp) {
      if (!this.playerPx) this.playerPx = { x: pp.x, y: pp.y };
      const d = Math.abs(this.playerPx.x - pp.x) + Math.abs(this.playerPx.y - pp.y);
      if (d > 2.5) {
        this.playerPx = { x: pp.x, y: pp.y };
      } else {
        this.playerPx.x += (pp.x - this.playerPx.x) * 0.28;
        this.playerPx.y += (pp.y - this.playerPx.y) * 0.28;
      }
      const cx = ox + this.playerPx.x * cell + cell / 2;
      const cy = oy + this.playerPx.y * cell + cell / 2;
      if ((this.flashes.get("player") ?? 0) > now) {
        ctx.fillStyle = "rgba(217,88,74,0.4)";
        ctx.fillRect(cx - cell / 2, cy - cell / 2, cell, cell);
      }
      ctx.fillStyle = "#e8c47a";
      ctx.fillText("@", cx, cy);
    }

    // floating numbers
    ctx.font = `${Math.floor(cell * 0.5)}px ui-monospace, monospace`;
    this.floats = this.floats.filter((f) => now - f.born < FLOAT_MS);
    for (const f of this.floats) {
      const t = (now - f.born) / FLOAT_MS;
      const cx = ox + f.x * cell + cell / 2;
      const cy = oy + f.y * cell + cell / 2 - t * cell;
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = f.color.startsWith("var") ? "#d9584a" : f.color;
      ctx.fillText(f.text, cx, cy);
      ctx.globalAlpha = 1;
    }
  }
}

function colorFor(e: Live): string {
  const c = e.components;
  if (c.openable) return "#b98b4e";
  if (c.mortal?.hostile) return "#d9584a";
  if (c.talks) return "#6fb3c0";
  if (c.portable) return "#e8c47a";
  if (c.flammable) return "#c8792e";
  return "#d8cbb0";
}
