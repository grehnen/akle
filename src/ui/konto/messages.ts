import {
  type CleanedNickname,
  cleanNickname,
  NICKNAME_MAX_GRAPHEMES,
  NICKNAME_MIN_GRAPHEMES,
} from "../../engine/nickname";
import type { PasskeyAttempt } from "../../accounts/passkeys";
import {
  LOGIN_CODE_DIGITS,
  MAX_FRIENDS,
  MAX_PASSKEYS,
  MAX_WAITING_REQUESTS,
  type Visibility,
} from "../../api/accountContract";
import type { ApiReply } from "../../globalStats/apiClient";

/** What went wrong with a field's form, and whether it is what the field holds. */
export type FieldError = { message: string; valueRefused: boolean };

export type Failure = Exclude<ApiReply<unknown>, { kind: "ok" }>;

const refusedValue = (message: string): FieldError => ({ message, valueRefused: true });
const failed = (message: string): FieldError => ({ message, valueRefused: false });

const UNREACHABLE = "Åkles server går inte att nå. Kontrollera anslutningen och försök igen.";

export const TRY_AGAIN = "Det gick inte just nu. Försök igen.";

/** Why a choice about the profile still stands as it was. */
export const NOT_SAVED = "Det gick inte att spara just nu. Försök igen.";

export const NO_ADDRESS = refusedValue("Skriv en giltig mejladress.");
export const NOT_A_CODE = refusedValue(`Koden har ${LOGIN_CODE_DIGITS} siffror.`);
export const CODE_GONE = refusedValue("Koden gäller inte längre. Skicka en ny.");
export const WRONG_ACCOUNT = refusedValue(
  "Den adressen hör inte till kontot. Skriv adressen du loggar in med, så skickar vi en ny kod.",
);

export const EMAIL_TAKEN = refusedValue(
  "Adressen hör redan till ett annat konto. Inget har ändrats. Använd en annan.",
);
export const EMAIL_UNCHANGED = refusedValue("Det är redan kontots adress. Skriv den nya.");

/** When to try again after a 429: only the cap for a whole day makes anyone wait over an hour. */
const whenToTryAgain = (seconds = 0): string =>
  seconds > 60 * 60 ? "Försök igen i morgon." : "Vänta en stund och försök igen.";

/** Why no code was sent. */
export function codeRequestError(reply: Failure): FieldError {
  if (reply.kind === "refused" && reply.status === 400) return NO_ADDRESS;
  if (reply.kind === "refused" && reply.status === 422) {
    return refusedValue("Det går inte att skicka mejl till den adressen. Använd en annan.");
  }
  if (reply.kind === "network-error") return failed(UNREACHABLE);
  if (reply.kind === "retry-later" && reply.status === 429) {
    const when = whenToTryAgain(reply.retryAfterSeconds);
    return failed(`Du har bett om många koder. ${when}`);
  }
  return failed(
    "Vi kan inte skicka koder just nu. Försök igen senare. Spelet fungerar som vanligt.",
  );
}

/**
 * Why a code didn't do what it was given for, `purpose`; `resent`: an older one is about as well,
 * which no longer works.
 */
export function codeCheckError(reply: Failure, resent: boolean, purpose: string): FieldError {
  if (reply.kind === "refused" && reply.status === 422) {
    return refusedValue(
      resent ? "Koden stämmer inte. Använd den senaste koden." : "Koden stämmer inte. Försök igen.",
    );
  }
  if (reply.kind === "refused" && reply.status === 410) return CODE_GONE;
  if (reply.kind === "network-error") return failed(UNREACHABLE);
  if (reply.kind === "retry-later" && reply.status === 429) {
    const when = whenToTryAgain(reply.retryAfterSeconds);
    return failed(`Du har försökt många gånger. ${when}`);
  }
  return failed(`Det går inte att ${purpose} just nu. Försök igen senare.`);
}

/** That a player can't be asked to be friends. */
export const requestsOffNote = (username: string): string =>
  `${username} tar inte emot vänförfrågningar.`;

/** Why the player with that username couldn't be asked. */
export function friendRequestError(reply: Failure, username: string): FieldError {
  if (reply.kind === "refused" && reply.status === 400) {
    return refusedValue("Det är ditt eget användarnamn.");
  }
  if (reply.kind === "refused" && reply.status === 403) {
    return refusedValue(requestsOffNote(username));
  }
  if (reply.kind === "refused" && reply.status === 404) {
    return refusedValue("Det finns inget konto med det användarnamnet. Kontrollera stavningen.");
  }
  if (reply.kind === "refused" && reply.status === 409) {
    return failed(
      `Det går inte att skicka fler. Du kan ha högst ${MAX_FRIENDS} vänner och ${MAX_WAITING_REQUESTS} förfrågningar som väntar på svar.`,
    );
  }
  if (reply.kind === "network-error") return failed(UNREACHABLE);
  return failed("Förfrågan kunde inte skickas just nu. Försök igen senare.");
}

/** Why accepting, a request or an invite, made nobody friends. */
export function friendshipError(reply: Failure): string {
  if (reply.kind === "refused" && reply.status === 409) {
    return `Det går inte, för en av er har redan ${MAX_FRIENDS} vänner.`;
  }
  if (reply.kind === "network-error") return UNREACHABLE;
  return TRY_AGAIN;
}

const VISIBILITY_NOTES: Record<Visibility, string> = {
  nobody: "Syns bara för dig",
  friends: "Syns för dina vänner",
  anyone: "Syns för alla, även utan konto",
};

/** Whom one of the player's own profile items is shown to. */
export const visibilityNote = (visibility: Visibility): string => VISIBILITY_NOTES[visibility];

type PasskeyFailure = Exclude<PasskeyAttempt<unknown>, { kind: "ok" }>;

const TOO_SLOW = "Det tog för lång tid. Försök igen.";

/** Why a passkey didn't log anyone in; nothing when the player closed the browser's dialog. */
export function passkeyLoginError(attempt: PasskeyFailure): string | undefined {
  if (attempt.kind === "cancelled") return undefined;
  if (attempt.kind === "refused" && attempt.status === 409) {
    return "Den passkeyn hör till ett annat konto. Välj en annan, eller använd en kod.";
  }
  if (attempt.kind === "refused" && attempt.status === 410) return TOO_SLOW;
  if (attempt.kind === "refused" && attempt.status === 422) {
    return "Det går inte att logga in med den passkeyn. Den kan vara borttagen från kontot. Använd en kod i stället.";
  }
  if (attempt.kind === "network-error") return UNREACHABLE;
  if (attempt.kind === "retry-later" && attempt.status === 429) {
    const when = whenToTryAgain(attempt.retryAfterSeconds);
    return `Du har försökt många gånger. ${when}`;
  }
  return "Det går inte att logga in med passkey just nu. Använd en kod i stället.";
}

/** Why a passkey wasn't added; nothing when the player closed the browser's dialog. */
export function passkeyAddError(attempt: PasskeyFailure): string | undefined {
  if (attempt.kind === "cancelled") return undefined;
  if (attempt.kind === "already-here") return "Den här enheten har redan en passkey för kontot.";
  if (attempt.kind === "refused" && attempt.status === 409) {
    return `Kontot har redan ${MAX_PASSKEYS} passkeys. Ta bort en först.`;
  }
  if (attempt.kind === "refused" && attempt.status === 410) return TOO_SLOW;
  if (attempt.kind === "refused" && attempt.status === 422) {
    return "Passkeyn kunde inte läggas till. Den kan redan finnas på ett konto.";
  }
  if (attempt.kind === "network-error") return UNREACHABLE;
  return "Det går inte att lägga till en passkey just nu. Försök igen senare.";
}

/** Why a username wasn't saved, at sign-up or when changing it. */
export function usernameError(reply: Failure): FieldError {
  if (reply.kind === "refused" && reply.status === 409) {
    return refusedValue("Namnet är upptaget. Välj ett annat.");
  }
  if (reply.kind === "refused" && (reply.status === 400 || reply.status === 422)) {
    return refusedValue("Det namnet går inte att använda. Välj ett annat.");
  }
  if (reply.kind === "network-error") return failed(UNREACHABLE);
  return failed("Användarnamnet kunde inte sparas just nu. Försök igen senare.");
}

/** Checks a typed username before it is sent: the name as saved, or what is wrong with it. */
export function checkUsername(typed: string): { username: string } | { error: FieldError } {
  const cleaned = cleanNickname(typed);
  return cleaned.kind === "ok"
    ? { username: cleaned.nickname }
    : { error: refusedValue(ruleMessage(cleaned)) };
}

function ruleMessage(cleaned: Extract<CleanedNickname, { kind: "invalid" }>): string {
  switch (cleaned.reason) {
    case "too-short":
      return `Användarnamnet behöver minst ${NICKNAME_MIN_GRAPHEMES} tecken.`;
    case "too-long":
      return `Användarnamnet får vara högst ${NICKNAME_MAX_GRAPHEMES} tecken.`;
    case "disallowed-character":
      return `Användarnamnet får inte innehålla ”${cleaned.character}”.`;
  }
}
