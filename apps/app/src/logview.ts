// The TEXT pane: an append-only log with a typewriter reveal and tap-able
// choices. Tapping the log skips the current reveal to the end.
export class LogView {
  private skip = false;

  constructor(private root: HTMLElement) {
    root.addEventListener("pointerdown", () => {
      this.skip = true;
    });
  }

  clear(): void {
    this.root.replaceChildren();
  }

  async line(speaker: string | undefined, text: string): Promise<void> {
    const div = document.createElement("div");
    div.className = "line";
    const narr = !speaker || speaker === "Narrator";
    if (!narr) {
      const s = document.createElement("span");
      s.className = "speaker";
      s.textContent = `${speaker}: `;
      div.appendChild(s);
    }
    const body = document.createElement("span");
    if (narr) body.className = "narr";
    div.appendChild(body);
    this.root.appendChild(div);
    await this.typewrite(body, text);
    this.scroll();
  }

  private async typewrite(el: HTMLElement, text: string): Promise<void> {
    this.skip = false;
    const total = text.length;
    const per = total > 120 ? 6 : 16;
    for (let i = 0; i <= total; i++) {
      if (this.skip) {
        el.textContent = text;
        break;
      }
      el.textContent = text.slice(0, i);
      if (i % 3 === 0) this.scroll();
      await wait(per);
    }
    el.textContent = text;
    await wait(90);
  }

  choose(options: string[]): Promise<number> {
    return new Promise((resolve) => {
      const box = document.createElement("div");
      box.className = "choices";
      options.forEach((opt, i) => {
        const b = document.createElement("button");
        b.className = "choice";
        b.textContent = opt;
        b.addEventListener("click", () => {
          box.remove();
          resolve(i);
        });
        box.appendChild(b);
      });
      this.root.appendChild(box);
      this.scroll();
    });
  }

  private scroll(): void {
    this.root.scrollTop = this.root.scrollHeight;
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
