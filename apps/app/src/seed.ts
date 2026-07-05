import type { Cartridge } from "@tapestry/schema";

// "The Brass Key" — hand-compiled to a Cartridge v1 (the compiler/Yarn parser
// lands in a later slice; scripts here are already Step[] form). This one seed
// exercises the whole model: components, hooks, the stdlib defaults, and every
// command the v1 VM supports.

const legend = {
  "#": { type: "wall", solid: true },
  ".": { type: "floor" },
  "@": { type: "spawn" },
} as const;

export const brassKey: Cartridge = {
  schemaVersion: 1,
  id: "the-brass-key",
  title: "The Brass Key",
  author: "chris",
  entry: { room: "tavern", spawn: [7, 3] },
  vars: { nerve: 2, hasKey: false },
  rooms: {
    tavern: {
      id: "tavern",
      width: 16,
      height: 8,
      tiles: [
        "################",
        "#..............#",
        "#..............#",
        "#......@.......#",
        "#..............#",
        "#..............#",
        "#..............#",
        "################",
      ],
      legend: { ...legend },
      onEnter: "tavern",
      entities: [
        {
          id: "mara",
          components: {
            position: { x: 11, y: 4 },
            renderable: { glyph: "K", name: "Barkeep Mara" },
            solid: true,
            talks: { script: "Mara" },
          },
        },
        {
          id: "brass_key",
          components: {
            position: { x: 4, y: 2 },
            renderable: { glyph: "$", name: "brass key" },
            portable: true,
          },
          hooks: { onTake: "GrabKey", onUse: "UseKey" },
        },
        {
          id: "cellar_door",
          components: {
            position: { x: 14, y: 6 },
            renderable: { glyph: "+", name: "cellar door" },
            solid: true,
            openable: { open: false, locked: true },
            exit: { to: "cellar" },
          },
        },
        {
          id: "oil_barrel",
          components: {
            position: { x: 2, y: 6 },
            renderable: { glyph: "o", name: "oil barrel" },
            solid: true,
            flammable: { burning: false, fuel: 6 },
          },
        },
      ],
    },
    cellar: {
      id: "cellar",
      width: 10,
      height: 6,
      tiles: ["##########", "#@.......#", "#........#", "#........#", "#........#", "##########"],
      legend: { ...legend },
      onEnter: "cellar",
      entities: [
        {
          id: "cellar_rat",
          components: {
            position: { x: 3, y: 3 },
            renderable: { glyph: "r", name: "cellar rat" },
            mortal: { hp: 2, atk: 1, hostile: true },
          },
        },
        {
          id: "smuggler",
          components: {
            position: { x: 8, y: 2 },
            renderable: { glyph: "S", name: "the smuggler" },
            mortal: { hp: 4, atk: 2, hostile: true },
            talks: { script: "Smuggler" },
          },
          hooks: { onBump: "Smuggler" },
        },
      ],
    },
  },
  scripts: {
    // ── stdlib (the default scripts components reference) ──
    OpenDoor: {
      title: "OpenDoor",
      steps: [
        {
          kind: "if",
          cond: "self.openable.locked",
          then: [{ kind: "line", speaker: "Narrator", text: "It's locked." }],
          else: [{ kind: "command", command: "set", args: ["self.openable.open", "true"] }],
        },
      ],
    },
    TakeItem: {
      title: "TakeItem",
      steps: [
        { kind: "command", command: "give", args: ["self"] },
        { kind: "line", speaker: "Narrator", text: "You pocket the {self.renderable.name}." },
      ],
    },
    Talk: {
      title: "Talk",
      steps: [{ kind: "command", command: "run", args: ["self.talks.script"] }],
    },
    Attack: {
      title: "Attack",
      steps: [
        { kind: "command", command: "damage", args: ["self", "player.mortal.atk"] },
        { kind: "line", speaker: "Narrator", text: "You strike the {self.renderable.name}." },
      ],
    },
    Die: {
      title: "Die",
      steps: [
        {
          kind: "if",
          cond: "self.mortal.drops",
          then: [
            { kind: "command", command: "spawn", args: ["self.mortal.drops", "self.position"] },
          ],
        },
        { kind: "command", command: "remove", args: ["self"] },
      ],
    },
    // ── authored ──
    tavern: {
      title: "tavern",
      steps: [
        {
          kind: "line",
          speaker: "Narrator",
          text: "The Salt Wife tavern — low beams, spilled ale, a shelf glinting by the door.",
        },
        {
          kind: "line",
          speaker: "Narrator",
          text: "Barkeep Mara watches from behind the bar. A cellar door waits to the east.",
        },
      ],
    },
    cellar: {
      title: "cellar",
      steps: [
        {
          kind: "line",
          speaker: "Narrator",
          text: "The cellar is close and damp. Barrels sweat in the dark.",
        },
        {
          kind: "line",
          speaker: "Narrator",
          text: "A rat bares its teeth near the stair. Beyond it, a figure waits.",
        },
      ],
    },
    Mara: {
      title: "Mara",
      steps: [
        { kind: "line", speaker: "Barkeep Mara", text: "You look lost, friend." },
        {
          kind: "choice",
          options: [
            {
              text: "I'm looking for the cellar.",
              steps: [
                {
                  kind: "line",
                  speaker: "Barkeep Mara",
                  text: "The cellar? Locked tight. You'll want the brass key on the shelf.",
                },
                {
                  kind: "if",
                  cond: "$hasKey",
                  then: [
                    {
                      kind: "line",
                      speaker: "Barkeep Mara",
                      text: "...which I see you've already palmed. Cheeky. Go on, then.",
                    },
                  ],
                },
              ],
            },
            {
              text: "Nothing. Just passing through.",
              steps: [
                {
                  kind: "line",
                  speaker: "Barkeep Mara",
                  text: "Hmph. Then mind the smuggler by the cellar stair.",
                },
              ],
            },
          ],
        },
      ],
    },
    Smuggler: {
      title: "Smuggler",
      steps: [
        {
          kind: "line",
          speaker: "Narrator",
          text: "The smuggler corners you on the stair, knife half-drawn.",
        },
        {
          kind: "choice",
          options: [
            {
              text: 'Bluff — "The watch is already outside."',
              if: "$nerve > 1",
              steps: [
                {
                  kind: "line",
                  speaker: "Smuggler",
                  text: "...You're bluffing. But I'm not paid enough for this.",
                },
                { kind: "command", command: "set", args: ["$smugglerFled", "true"] },
                { kind: "command", command: "remove", args: ["self"] },
              ],
            },
            {
              text: "Crack his hand with the key",
              if: "$hasKey",
              steps: [
                {
                  kind: "line",
                  speaker: "Narrator",
                  text: "The iron key turns your fist to a hammer. The knife clatters away.",
                },
                { kind: "command", command: "damage", args: ["self", "99"] },
              ],
            },
            {
              text: "Back away slowly",
              steps: [
                { kind: "line", speaker: "Smuggler", text: "That's right. Walk." },
                { kind: "command", command: "set", args: ["$nerve", "$nerve - 1"] },
              ],
            },
          ],
        },
      ],
    },
    GrabKey: {
      title: "GrabKey",
      steps: [
        { kind: "command", command: "set", args: ["$hasKey", "true"] },
        {
          kind: "line",
          speaker: "Narrator",
          text: "Heavy iron, worn smooth. Hold it, then use it on a lock.",
        },
      ],
    },
    // Context-aware: the key does different things in hand vs. on a target — all
    // decided by the script, no authored verbs.
    UseKey: {
      title: "UseKey",
      steps: [
        {
          kind: "if",
          cond: '$context == "hand"',
          then: [
            {
              kind: "if",
              cond: "target.openable",
              then: [
                { kind: "command", command: "set", args: ["target.openable.locked", "false"] },
                {
                  kind: "line",
                  speaker: "Narrator",
                  text: "The brass key bites, turns, and the lock gives.",
                },
              ],
              else: [
                { kind: "line", speaker: "Narrator", text: "The key finds nothing to turn here." },
              ],
            },
          ],
          else: [{ kind: "line", speaker: "Narrator", text: "A heavy brass key." }],
        },
      ],
    },
  },
};
