import type { ComponentProps } from "react";
import { useLoaded } from "../useLoaded";
import type { AccountPage } from "./AccountPage";

const loadAccountPage = () => import("./AccountPage");

/** The account page, whose code loads only when it opens, so the game's doesn't grow. */
export function LazyAccountPage(props: ComponentProps<typeof AccountPage>) {
  const { loaded, failed } = useLoaded(loadAccountPage);
  if (loaded) return <loaded.AccountPage {...props} />;
  return failed ? (
    <p role="alert">Sidan kunde inte laddas. Kontrollera anslutningen och ladda om den.</p>
  ) : (
    <p role="status">Laddar…</p>
  );
}
