import type { Cartridge } from "@tapestry/schema";
import { get, set } from "idb-keyval";
import { brassKey } from "./seed.ts";

// The single source of truth for CONTENT (the live Cartridge). Editing mutates
// it in place through begin()/commit(); undo snapshots the JSON before a change.
// `version` bumps on every change so the play runtime can tell when to rebuild.
const CART_KEY = "tapestry:cart";
const UNDO_MAX = 50;

type Listener = () => void;

export class Store {
  cart: Cartridge;
  version = 0;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private listeners = new Set<Listener>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  private constructor(cart: Cartridge) {
    this.cart = cart;
  }

  static async load(): Promise<Store> {
    let cart: Cartridge | undefined;
    try {
      cart = (await get(CART_KEY)) as Cartridge | undefined;
    } catch {
      cart = undefined;
    }
    if (!cart || cart.schemaVersion !== 1) cart = structuredClone(brassKey);
    return new Store(cart);
  }

  subscribe(l: Listener): void {
    this.listeners.add(l);
  }
  private emit(): void {
    for (const l of this.listeners) l();
  }

  /** Snapshot for undo — call BEFORE mutating. */
  begin(): void {
    this.undoStack.push(JSON.stringify(this.cart));
    if (this.undoStack.length > UNDO_MAX) this.undoStack.shift();
    this.redoStack = [];
  }
  /** Persist + notify subscribers (triggers re-render). */
  commit(): void {
    this.version++;
    this.scheduleSave();
    this.emit();
  }
  /** Persist without a re-render — for live text edits mid-typing. */
  saveOnly(): void {
    this.version++;
    this.scheduleSave();
  }
  /** Atomic structural edit: snapshot, mutate, persist, re-render. */
  edit(fn: () => void): void {
    this.begin();
    fn();
    this.commit();
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  undo(): void {
    const prev = this.undoStack.pop();
    if (prev === undefined) return;
    this.redoStack.push(JSON.stringify(this.cart));
    this.cart = JSON.parse(prev) as Cartridge;
    this.commit();
  }
  redo(): void {
    const next = this.redoStack.pop();
    if (next === undefined) return;
    this.undoStack.push(JSON.stringify(this.cart));
    this.cart = JSON.parse(next) as Cartridge;
    this.commit();
  }
  replace(cart: Cartridge): void {
    this.begin();
    this.cart = cart;
    this.commit();
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      void set(CART_KEY, this.cart).catch(() => {});
    }, 300);
  }
}
