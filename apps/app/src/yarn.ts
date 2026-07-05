import type { Choice, CommandName, Script, Step } from "@tapestry/schema";

// A small Yarn-subset text format that round-trips with Step[]. This is the
// compiler's dialogue front-end and the script editor's on-screen syntax.
//
//   Speaker: text            → line (speaker)
//   text                     → line (Narrator)
//   <<cmd args>>             → command  (set uses "target = value")
//   <<if COND>> … <<else>> … <<endif>>   → if
//   -> option text <<if G>>  → choice option; its steps are indented beneath

export class YarnError extends Error {
  line: number;
  constructor(line: number, message: string) {
    super(message);
    this.line = line;
  }
}

// ── serialize (Step[] → text) ───────────────────────────────────────────────────
export function serialize(script: Script): string {
  return serializeSteps(script.steps, 0).join("\n");
}

function serializeSteps(steps: Step[], depth: number): string[] {
  const pad = "  ".repeat(depth);
  const out: string[] = [];
  for (const st of steps) {
    if (st.kind === "line") {
      out.push(pad + (st.speaker ? `${st.speaker}: ` : "") + st.text);
    } else if (st.kind === "command") {
      out.push(
        `${pad}<<${st.command} ${serializeArgs(st.command, st.args)}>>`.replace(/ >>$/, ">>"),
      );
    } else if (st.kind === "if") {
      out.push(`${pad}<<if ${st.cond}>>`);
      out.push(...serializeSteps(st.then, depth + 1));
      if (st.else) {
        out.push(`${pad}<<else>>`);
        out.push(...serializeSteps(st.else, depth + 1));
      }
      out.push(`${pad}<<endif>>`);
    } else {
      for (const o of st.options) {
        out.push(`${pad}-> ${o.text}${o.if ? ` <<if ${o.if}>>` : ""}`);
        out.push(...serializeSteps(o.steps, depth + 1));
      }
    }
  }
  return out;
}

function serializeArgs(command: string, args: string[]): string {
  if (command === "set" && args.length >= 2) return `${args[0]} = ${args[1]}`;
  return args.join(" ");
}

// ── parse (text → Step[]) ────────────────────────────────────────────────────────
interface Ln {
  indent: number;
  t: string;
  n: number;
}

export function parse(text: string): Step[] {
  const lines: Ln[] = text
    .replace(/\r/g, "")
    .split("\n")
    .map((r, idx) => ({ indent: r.match(/^ */)?.[0].length ?? 0, t: r.trim(), n: idx + 1 }));
  const state = { i: 0 };

  const at = (marker: string): boolean => state.i < lines.length && lines[state.i]?.t === marker;

  const parseSeq = (minIndent: number): Step[] => {
    const steps: Step[] = [];
    while (state.i < lines.length) {
      const ln = lines[state.i];
      if (!ln) break;
      if (ln.t === "") {
        state.i++;
        continue;
      }
      if (ln.indent < minIndent) break;
      if (ln.t === "<<else>>" || ln.t === "<<endif>>") break;
      if (ln.t.startsWith("->")) steps.push(parseChoice(ln.indent));
      else if (ln.t.startsWith("<<if ")) steps.push(parseIf(ln.indent));
      else if (ln.t.startsWith("<<") && ln.t.endsWith(">>")) {
        steps.push(parseCommand(ln.t, ln.n));
        state.i++;
      } else {
        steps.push(parseLine(ln.t));
        state.i++;
      }
    }
    return steps;
  };

  const parseChoice = (indent: number): Step => {
    const options: Choice[] = [];
    while (state.i < lines.length) {
      const ln = lines[state.i];
      if (!ln || ln.indent !== indent || !ln.t.startsWith("->")) break;
      let body = ln.t.slice(2).trim();
      let guard: string | undefined;
      const gm = body.match(/\s*<<if\s+(.+?)>>\s*$/);
      if (gm) {
        guard = gm[1];
        body = body.slice(0, gm.index).trim();
      }
      state.i++;
      const steps = parseSeq(indent + 1);
      options.push(guard ? { text: body, if: guard, steps } : { text: body, steps });
    }
    return { kind: "choice", options };
  };

  const parseIf = (indent: number): Step => {
    const head = lines[state.i]?.t ?? "";
    const cond = head
      .slice(2, -2)
      .trim()
      .replace(/^if\s+/, "");
    state.i++;
    const thenB = parseSeq(indent + 1);
    let elseB: Step[] | undefined;
    if (at("<<else>>")) {
      state.i++;
      elseB = parseSeq(indent + 1);
    }
    if (at("<<endif>>")) state.i++;
    return elseB
      ? { kind: "if", cond, then: thenB, else: elseB }
      : { kind: "if", cond, then: thenB };
  };

  return parseSeq(0);
}

function parseCommand(raw: string, n: number): Step {
  const inner = raw.slice(2, -2).trim();
  if (inner.startsWith("set ")) {
    const rest = inner.slice(4);
    const eq = rest.indexOf("=");
    if (eq >= 0)
      return {
        kind: "command",
        command: "set",
        args: [rest.slice(0, eq).trim(), rest.slice(eq + 1).trim()],
      };
    return { kind: "command", command: "set", args: [rest.trim()] };
  }
  const parts = inner.split(/\s+/);
  const command = parts[0];
  if (!command) throw new YarnError(n, "empty command");
  return { kind: "command", command: command as CommandName, args: parts.slice(1) };
}

function parseLine(t: string): Step {
  const m = t.match(/^([A-Za-z][\w' ]*?):\s(.*)$/);
  if (m?.[1] && m[2] !== undefined) return { kind: "line", speaker: m[1], text: m[2] };
  return { kind: "line", text: t };
}
