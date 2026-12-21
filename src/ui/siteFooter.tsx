import { createContext, useContext, useLayoutEffect } from "react";
import { AppLink } from "./AppLink";
import { PRIVACY_PATH } from "./PrivacyNotice";

/**
 * Lets a screen's own footer take over the privacy link from the page's footer line: calling it
 * hides that line until the returned release is called.
 */
export const SiteFooterContext = createContext<(() => () => void) | undefined>(undefined);

/** While `carries`, the page's footer line is hidden, as the caller's footer has the link. */
export function useCarriesPrivacyLink(carries: boolean) {
  const takeOver = useContext(SiteFooterContext);
  useLayoutEffect(() => (carries && takeOver ? takeOver() : undefined), [carries, takeOver]);
}

/** The link to the privacy notice, as every footer words it. */
export function PrivacyLink() {
  return <AppLink href={PRIVACY_PATH}>Integritetspolicy</AppLink>;
}
