import type { ReactNode } from "react";
import { useLoaded } from "./useLoaded";

/**
 * A page few players open, whose code loads only when it does, so the game's doesn't grow. `load`
 * must keep its identity between renders.
 */
export function LazyPage<Loaded>({
  load,
  children,
}: {
  load: () => Promise<Loaded>;
  children: (loaded: Loaded) => ReactNode;
}) {
  const { loaded, failed } = useLoaded(load);
  if (loaded) return children(loaded);
  return failed ? (
    <p role="alert">Sidan kunde inte laddas. Kontrollera anslutningen och ladda om den.</p>
  ) : (
    <p role="status">Laddar…</p>
  );
}
