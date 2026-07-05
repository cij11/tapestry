import { get, set } from "idb-keyval";

const SESSION = "tapestry:session";

export async function loadSession<T>(): Promise<T | undefined> {
  try {
    return (await get(SESSION)) as T | undefined;
  } catch {
    return undefined;
  }
}

export async function saveSession(value: unknown): Promise<void> {
  try {
    await set(SESSION, value);
  } catch {
    // best-effort autosave; ignore quota/private-mode failures
  }
}
