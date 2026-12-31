import type { ComponentProps } from "react";
import { LazyPage } from "../LazyPage";
import type { ProfilePage } from "./ProfilePage";

const loadProfilePage = () => import("./ProfilePage");

/** A profile, loaded as it opens. */
export const LazyProfilePage = (props: ComponentProps<typeof ProfilePage>) => (
  <LazyPage load={loadProfilePage}>{(page) => <page.ProfilePage {...props} />}</LazyPage>
);
