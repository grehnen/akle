/** What the tests' stand-ins for the server and the browser are busy with right now. */
const inProgress = new Set<{ what: string }>();
let changes = 0;

/** Runs `work`, which `settle` then waits for. */
export async function asWorkInProgress<T>(what: string, work: () => T | Promise<T>): Promise<T> {
  const entry = { what };
  inProgress.add(entry);
  changes += 1;
  try {
    return await work();
  } finally {
    inProgress.delete(entry);
    changes += 1;
  }
}

export const workInProgress = () => [...inProgress].map(({ what }) => what);
/** Goes up each time work starts or ends. */
export const workChanges = () => changes;
