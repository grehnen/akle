import type { KeyValueStorage } from "./storage";

/**
 * Makes several changes to what the browser keeps as one: `change` gets the storage to make them
 * in, and if there isn't room for one of them all are undone. False when they were.
 */
export function allOrNothing(
  storage: KeyValueStorage,
  change: (storage: KeyValueStorage) => void,
): boolean {
  const before = new Map<string, string | null>();
  const remember = (key: string) => {
    if (!before.has(key)) before.set(key, storage.getItem(key));
  };
  let failed = false;
  change({
    getItem: (key) => storage.getItem(key),
    setItem(key, value) {
      remember(key);
      try {
        storage.setItem(key, value);
      } catch (error) {
        failed = true;
        throw error;
      }
    },
    removeItem(key) {
      remember(key);
      storage.removeItem(key);
    },
  });
  if (!failed) return true;
  const changed = [...before].filter(([key, text]) => storage.getItem(key) !== text);
  // Emptied first, so that there is room for what was there.
  for (const [key] of changed) storage.removeItem(key);
  for (const [key, text] of changed) {
    if (text !== null) storage.setItem(key, text);
  }
  return false;
}
