/** Where the account is: the page at `/konto`, which opens on the account's friends. */
export const ACCOUNT_PATH = "/konto";
/** The account page's tabs, each at an address of its own. */
export const FRIENDS_PATH = "/konto/vanner";
export const SETTINGS_PATH = "/konto/installningar";

/** Where profiles are, one per account. */
export const PROFILE_PATH = "/profil";
export const profilePath = (username: string) =>
  `${PROFILE_PATH}?namn=${encodeURIComponent(username)}`;

/** Where the privacy notice is. */
export const PRIVACY_PATH = "/integritet";
