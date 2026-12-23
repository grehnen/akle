import type { ComponentProps } from "react";
import { LazyPage } from "./LazyPage";
import type { PrivacyNotice } from "./PrivacyNotice";

const loadPrivacyNotice = () => import("./PrivacyNotice");

/** The privacy notice, loaded as it opens: it is longer than many a screen of the game. */
export const LazyPrivacyNotice = (props: ComponentProps<typeof PrivacyNotice>) => (
  <LazyPage load={loadPrivacyNotice}>{(page) => <page.PrivacyNotice {...props} />}</LazyPage>
);
