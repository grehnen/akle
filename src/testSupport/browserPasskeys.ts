import { softwareAuthenticator } from "./softwareAuthenticator";

type Authenticator = Awaited<ReturnType<typeof softwareAuthenticator>>;

/** The browser's passkey dialogs, as the player answers them. */
export type BrowserPasskeys = {
  /** The passkeys on the device, oldest first; logging in picks the last. */
  passkeys: Authenticator[];
  /** How the next dialogs fail, by the `DOMException` name browsers use; undefined: they don't. */
  failure: string | undefined;
  /** How many dialogs have been shown. */
  dialogs: number;
};

/**
 * Gives the test's browser passkeys, made in software: `navigator.credentials` as the real
 * `@simplewebauthn/browser` calls it. Take it away with `restore`.
 */
export function installBrowserPasskeys(origin: string): BrowserPasskeys & { restore(): void } {
  const browser: BrowserPasskeys = { passkeys: [], failure: undefined, dialogs: 0 };
  const openDialog = () => {
    browser.dialogs += 1;
    if (browser.failure) throw new DOMException("As the browser says it", browser.failure);
  };
  const credentials = {
    async create({ publicKey }: { publicKey: PublicKeyCredentialCreationOptions }) {
      openDialog();
      const authenticator = await softwareAuthenticator(origin);
      browser.passkeys.push(authenticator);
      return asCredential(
        await authenticator.register({
          ...publicKey,
          challenge: base64url(publicKey.challenge),
          user: { ...publicKey.user, id: base64url(publicKey.user.id) },
        }),
      );
    },
    async get({ publicKey }: { publicKey: PublicKeyCredentialRequestOptions }) {
      openDialog();
      const authenticator = browser.passkeys.at(-1);
      if (!authenticator) throw new DOMException("No passkey", "NotAllowedError");
      return asCredential(
        await authenticator.logIn({ ...publicKey, challenge: base64url(publicKey.challenge) }),
      );
    },
  };
  const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: Object.create(globalThis.navigator, { credentials: { value: credentials } }),
  });
  Object.assign(globalThis, { PublicKeyCredential: function PublicKeyCredential() {} });
  return Object.assign(browser, {
    restore() {
      Reflect.deleteProperty(globalThis, "PublicKeyCredential");
      if (navigatorBefore) Object.defineProperty(globalThis, "navigator", navigatorBefore);
      else Reflect.deleteProperty(globalThis, "navigator");
    },
  });
}

/** The parts of a response that a browser hands over as bytes, not text. */
const BYTES = [
  "clientDataJSON",
  "attestationObject",
  "authenticatorData",
  "signature",
  "userHandle",
];

/** The authenticator's answer as a browser's `PublicKeyCredential`. */
function asCredential({ id, response }: { id: string; response: object }) {
  const { transports, ...parts } = response as Record<string, unknown>;
  return {
    id,
    rawId: fromBase64url(id),
    type: "public-key",
    response: {
      ...Object.fromEntries(
        Object.entries(parts).map(([name, value]) => [
          name,
          BYTES.includes(name) && typeof value === "string" ? fromBase64url(value) : value,
        ]),
      ),
      getTransports: () => transports,
    },
    getClientExtensionResults: () => ({}),
  };
}

const base64url = (bytes: BufferSource) =>
  Buffer.from(
    ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer) : new Uint8Array(bytes),
  ).toString("base64url");
const fromBase64url = (text: string) => new Uint8Array(Buffer.from(text, "base64url")).buffer;
