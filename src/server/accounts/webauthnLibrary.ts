/*
 * The only module that imports the passkey library, which is several times the size of the rest of the
 * Worker. Import this one with `await import()`, where a passkey is made or used, so the game's
 * requests never load it and a fault in it can't stop them.
 */
import {
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { decodeAttestationObject, isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";
import type { PasskeyOptions, PasskeyResponse } from "../../api/accountContract";
import type { Site } from "./deployment";

/** The challenge in a passkey's options, which its response must carry and answers only once. */
export interface Ceremony {
  challenge: string;
  options: PasskeyOptions;
}

/** A passkey as the server keeps it, in base64url. */
export interface PasskeyCredential {
  id: string;
  publicKey: string;
  /** Goes up with each use, on the authenticators that count. */
  counter: number;
}

const RP_NAME = "Åkle";
/** Ed25519, ES256 and RS256: what authenticators offer, and all that is accepted back. */
const ALGORITHMS = [-8, -7, -257];

/** What `navigator.credentials.create()` needs to make a passkey for the account. */
export async function registrationCeremony(
  site: Site,
  account: { id: string; username: string },
  existing: { id: string; transports: string[] }[],
  timeout: number,
): Promise<Ceremony> {
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: site.rpId,
    userID: new TextEncoder().encode(account.id),
    userName: account.username,
    userDisplayName: account.username,
    timeout,
    attestationType: "none",
    // Discoverable, so that logging in needs no username.
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    excludeCredentials: existing.map(({ id, transports }) => ({
      id,
      transports: transports as AuthenticatorTransport[],
    })),
    supportedAlgorithmIDs: ALGORITHMS,
  });
  return { challenge: options.challenge, options };
}

/** What `navigator.credentials.get()` needs to log in; it names no account or passkey. */
export async function loginCeremony(site: Site, timeout: number): Promise<Ceremony> {
  const options = await generateAuthenticationOptions({
    rpID: site.rpId,
    timeout,
    userVerification: "preferred",
  });
  return { challenge: options.challenge, options };
}

/** The passkey the response made for `challenge` on `site`, or undefined when it isn't genuine. */
export async function verifyRegistration(
  site: Site,
  challenge: string,
  response: PasskeyResponse,
): Promise<PasskeyCredential | undefined> {
  try {
    const registration = response as RegistrationResponseJSON;
    // Attestation says who made the authenticator. It wasn't asked for, and checking it would have
    // the library trust, and possibly fetch from, certificates in the response. So it is dropped.
    const attestation = decodeAttestationObject(
      isoBase64URL.toBuffer(registration.response.attestationObject),
    );
    const withoutStatement = isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, string>>([
        ["fmt", "none"],
        ["attStmt", new Map<string, string>()],
        ["authData", attestation.get("authData")],
      ]),
    );
    const { registrationInfo } = await verifyRegistrationResponse({
      response: {
        ...registration,
        response: {
          ...registration.response,
          attestationObject: isoBase64URL.fromBuffer(withoutStatement),
        },
      },
      expectedChallenge: challenge,
      expectedOrigin: site.origin,
      expectedRPID: site.rpId,
      requireUserVerification: false,
      supportedAlgorithmIDs: ALGORITHMS,
    });
    if (!registrationInfo) return undefined;
    const { id, publicKey, counter } = registrationInfo.credential;
    return { id, publicKey: isoBase64URL.fromBuffer(publicKey), counter };
  } catch {
    return undefined;
  }
}

/**
 * The passkey's new counter when it signed `challenge` on `site` for the account it was made for;
 * undefined when it didn't.
 */
export async function verifyLogin(
  site: Site,
  challenge: string,
  response: PasskeyResponse,
  accountId: string,
  passkey: PasskeyCredential,
): Promise<number | undefined> {
  try {
    const login = response as AuthenticationResponseJSON;
    // The library leaves this to its caller: the user handle is the account ID.
    const { userHandle } = login.response;
    if (!userHandle || isoBase64URL.toUTF8String(userHandle) !== accountId) return undefined;
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response: login,
      expectedChallenge: challenge,
      expectedOrigin: site.origin,
      expectedRPID: site.rpId,
      requireUserVerification: false,
      credential: {
        id: passkey.id,
        publicKey: isoBase64URL.toBuffer(passkey.publicKey),
        counter: passkey.counter,
      },
    });
    return verified ? authenticationInfo.newCounter : undefined;
  } catch {
    return undefined;
  }
}
