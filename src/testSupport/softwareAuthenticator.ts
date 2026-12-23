/** What the server's WebAuthn options hold that an authenticator needs. */
interface CreationOptions {
  challenge: string;
  rp: { id: string };
  user: { id: string };
}
interface RequestOptions {
  challenge: string;
  rpId: string;
}

/** How a response strays from what a real browser would send. */
export interface Tampering {
  origin?: string;
  rpId?: string;
  challenge?: string;
  type?: string;
  userHandle?: string | undefined;
  counter?: number;
  /** An attestation statement's format, sent with a statement that proves nothing. */
  attestationFormat?: string;
}

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const HAS_CREDENTIAL = 0x40;

/**
 * A passkey made in software: a real P-256 key pair and real signatures, so tests run the server's
 * own verification. `origin` is the page the browser says it is on.
 */
export async function softwareAuthenticator(origin: string) {
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const credentialId = crypto.getRandomValues(new Uint8Array(16));
  const id = base64url(credentialId);
  let userHandle: string | undefined;

  const clientData = (type: string, challenge: string, tampering: Tampering) =>
    utf8(
      JSON.stringify({
        type: tampering.type ?? type,
        challenge: tampering.challenge ?? challenge,
        origin: tampering.origin ?? origin,
        crossOrigin: false,
      }),
    );
  const credential = (response: object) => ({
    id,
    rawId: id,
    type: "public-key",
    clientExtensionResults: {},
    response,
  });

  return {
    id,

    /** `navigator.credentials.create()`: the new passkey's registration, in its JSON form. */
    async register(options: object, tampering: Tampering = {}) {
      const { challenge, rp, user } = options as CreationOptions;
      userHandle = user.id;
      const { x, y } = await crypto.subtle.exportKey("jwk", publicKey);
      const coseKey = cbor(
        new Map<number, CborValue>([
          [1, 2], // kty: EC2
          [3, -7], // alg: ES256
          [-1, 1], // crv: P-256
          [-2, fromBase64url(x!)],
          [-3, fromBase64url(y!)],
        ]),
      );
      const authenticatorData = concat(
        await rpIdHash(tampering.rpId ?? rp.id),
        [USER_PRESENT | USER_VERIFIED | HAS_CREDENTIAL],
        uint32(tampering.counter ?? 0),
        new Uint8Array(16), // AAGUID: none
        [0, credentialId.length],
        credentialId,
        coseKey,
      );
      const format = tampering.attestationFormat;
      const attestationObject = cbor(
        new Map<string, CborValue>([
          ["fmt", format ?? "none"],
          ["attStmt", new Map(format ? [["sig", new Uint8Array(8)]] : [])],
          ["authData", authenticatorData],
        ]),
      );
      return credential({
        clientDataJSON: base64url(clientData("webauthn.create", challenge, tampering)),
        attestationObject: base64url(attestationObject),
        transports: ["internal", "hybrid"],
      });
    },

    /** `navigator.credentials.get()`: a signed login, in its JSON form. */
    async logIn(options: object, tampering: Tampering = {}) {
      const { challenge, rpId } = options as RequestOptions;
      const authenticatorData = concat(
        await rpIdHash(tampering.rpId ?? rpId),
        [USER_PRESENT | USER_VERIFIED],
        uint32(tampering.counter ?? 0),
      );
      const clientDataJSON = clientData("webauthn.get", challenge, tampering);
      const signature = await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        privateKey,
        concat(authenticatorData, await sha256(clientDataJSON)),
      );
      return credential({
        clientDataJSON: base64url(clientDataJSON),
        authenticatorData: base64url(authenticatorData),
        signature: base64url(derSignature(new Uint8Array(signature))),
        userHandle: "userHandle" in tampering ? tampering.userHandle : userHandle,
      });
    },
  };
}

type Bytes = Uint8Array<ArrayBuffer>;

const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const sha256 = async (bytes: Bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
const rpIdHash = (rpId: string) => sha256(utf8(rpId));
const uint32 = (value: number) => [value >>> 24, value >>> 16, value >>> 8, value];
const base64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const fromBase64url = (text: string): Bytes => new Uint8Array(Buffer.from(text, "base64url"));

function concat(...parts: ArrayLike<number>[]): Bytes {
  const joined = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

type CborValue = number | string | Uint8Array | Map<string | number, CborValue>;

/** The little of CBOR that WebAuthn needs: integers, text, bytes and maps. */
function cbor(value: CborValue): Bytes {
  if (typeof value === "number") return value < 0 ? cborHead(1, -1 - value) : cborHead(0, value);
  if (typeof value === "string") return concat(cborHead(3, utf8(value).length), utf8(value));
  if (value instanceof Uint8Array) return concat(cborHead(2, value.length), value);
  const entries = [...value].flatMap(([key, entry]) => [cbor(key), cbor(entry)]);
  return concat(cborHead(5, value.size), ...entries);
}

function cborHead(majorType: number, size: number): Bytes {
  const type = majorType << 5;
  if (size < 24) return concat([type | size]);
  return size < 256 ? concat([type | 24, size]) : concat([type | 25, size >>> 8, size]);
}

/** WebCrypto signs as r then s; WebAuthn sends them as two DER integers. */
function derSignature(signature: Uint8Array): Bytes {
  const integer = (bytes: Uint8Array) => {
    const start = bytes.findIndex((byte) => byte !== 0);
    const digits = bytes.subarray(start);
    const positive = concat(digits[0]! >= 0x80 ? [0] : [], digits);
    return concat([2, positive.length], positive);
  };
  const body = concat(integer(signature.subarray(0, 32)), integer(signature.subarray(32)));
  return concat([0x30, body.length], body);
}
