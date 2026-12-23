import type { ComponentProps } from "react";
import { LazyPage } from "../LazyPage";
import type { AccountPage } from "./AccountPage";

const loadAccountPage = () => import("./AccountPage");

/** The account page, loaded as it opens. */
export const LazyAccountPage = (props: ComponentProps<typeof AccountPage>) => (
  <LazyPage load={loadAccountPage}>{(page) => <page.AccountPage {...props} />}</LazyPage>
);
