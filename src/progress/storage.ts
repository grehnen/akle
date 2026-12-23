/** The slice of the Web Storage API that progress is kept in. */
export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function memoryStorage(): KeyValueStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
  };
}

/** localStorage when the browser allows it; otherwise progress lasts only until a reload. */
export function browserStorage(): KeyValueStorage {
  try {
    const storage = globalThis.localStorage;
    if (storage !== undefined) {
      storage.getItem("akle:game");
      return storage;
    }
  } catch {
    // Storage blocked, e.g. by privacy settings.
  }
  return memoryStorage();
}

/** sessionStorage when the browser allows it, for what should last only this browser session. */
export function browserSessionStorage(): KeyValueStorage {
  try {
    const storage = globalThis.sessionStorage;
    if (storage !== undefined) {
      storage.getItem("akle:result-tab");
      return storage;
    }
  } catch {
    // Storage blocked, e.g. by privacy settings.
  }
  return memoryStorage();
}

export function readJson(storage: KeyValueStorage, key: string): unknown {
  try {
    const text = storage.getItem(key);
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Writes `value`; false when the storage is full or blocked, and what was there stays. */
export function writeJson(storage: KeyValueStorage, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // The game still plays, it just won't survive a reload.
    return false;
  }
}

export function removeKey(storage: KeyValueStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Blocked storage: there's nothing kept to remove, or it stays and is read again next time.
  }
}
