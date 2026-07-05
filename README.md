# tapestry

A pocket authoring tool for small, cheap, **hand-made** games — roguelike / MUD /
interactive-fiction shaped. You tap out ascii maps and write Yarn dialogue **on your
phone**, hit Play, and it runs right there. Offline. No engine, no physics, no server.

It compiles to a **frozen `Cartridge` v1** artifact. That artifact is the contract
with the "real" deterministic engine later — but tapestry never depends on that engine
shifting under it. You author against v1; the engine grows on its own clock.

## Run it on your phone (Android)

Once this repo is pushed (public), GitHub Actions builds and deploys it to GitHub
Pages automatically. Then, on your phone:

1. Open **`https://cij11.github.io/tapestry/`** in **Chrome**.
2. Menu (**⋮**) → **Install app** (or **Add to Home screen**).
3. Launch it from your home screen — it runs **standalone and offline**, and updates
   itself whenever the repo is pushed again.

No app store, no APK, no account, no credentials. It's a PWA: the first visit caches
everything, so it works with no signal (on a plane, in a car).

**Other ways to run it**
- **Local network (for development):** `pnpm install && pnpm --filter @tapestry/app dev --host`,
  then open the printed `http://<LAN-IP>:5173/tapestry/` on a phone on the same wifi.
  (Plays in-browser, but a *true* install needs HTTPS — use the Pages URL for that.)
- **Any static host:** `pnpm --filter @tapestry/app build` and serve `apps/app/dist/`.
- **APK (optional):** wrap the deployed PWA with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap)
  into a TWA if you want a sideloadable file. Overkill vs. the PWA install above.

## Two ideas

**1. Two runtimes, one artifact.**
- **tapestry** (this repo) = the *narrative* runtime: a walkable ascii grid + a script
  VM + a variable store. Runs on your phone.
- **the real engine** = the *mechanical* runtime. Physics, GPU sim, netcode. Later.
- **the Cartridge** = the shared file both read.

Where they overlap — dialogue, flags, items, terrain — they agree. Where they don't —
real combat, physics — tapestry **stubs it as dialogue**. You write in Yarn what *could*
happen in an encounter; mechanics get wired into the proper engine later. The content
survives because it was always intent.

**2. A capped vocabulary; unlimited content.** (`BUDGET.md`)
- **Commands** (≤10): the only primitives that touch the world — `<<set>>`, `<<damage>>`…
- **Scripts** (unlimited): Yarn nodes composing commands. One type covers narration,
  dialogue, encounters, and world-logic. Behavior is scripts bound to **hooks**
  (`onBump`, `onDeath`…); components ship overridable **default** scripts.
- **The governor:** the cap is on *commands*, never *scripts*. Scripts are the escape
  hatch. A script used *everywhere* is the only thing that earns an 11th command
  (promotion). That's what stops the engine from growing forever.

## Why it exists

Content authoring is the one loop that can't be delegated — its objective function is
your taste. Building the *tool* is delegatable and done once. Making the *content* is
you, on your phone, for free, off the main loop. This repo is the tool. You are the
content pipeline.

## Status

Sketch. The schema (`packages/schema`) and a full sample game (`content/example`) are
real. The compiler and the phone player are the two things to build next, both against
the frozen schema. See `SPEC.md`.
