import { LOGIN_CODE_MINUTES } from "../../api/accountContract";
import type { LoginEmailSender } from "../../accounts/loginEmailSender";

/**
 * What came of sending a login code: `undeliverable` when this address can't get mail, whoever
 * asks; `refused` when it certainly wasn't sent, for a reason that isn't the address; `unclear`
 * when it failed but may still arrive.
 */
export type DeliveryOutcome = "sent" | "undeliverable" | "refused" | "unclear";

/** How a login code reaches the player: the one place that knows the email service. Never throws. */
export interface LoginCodeDelivery {
  /** `code` is its digits only. */
  deliver(to: string, code: string): Promise<DeliveryOutcome>;
}

/** The part of Cloudflare's `send_email` binding used here; the real binding satisfies it. */
export interface SendEmail {
  send(message: {
    to: string;
    from: { email: string; name: string };
    subject: string;
    text: string;
    html: string;
  }): Promise<unknown>;
}

/** A code as people read it: `1234 5678`. */
export const spacedCode = (code: string): string => code.replace(/^(\d{4})(\d{4})$/, "$1 $2");

/** The email service's errors about the recipient's address. */
const UNDELIVERABLE = new Set(["E_RECIPIENT_SUPPRESSED", "E_RECIPIENT_NOT_ALLOWED"]);
/** Its errors that must come before anything is sent, besides every `E_SENDER_…`. */
const REFUSED = new Set([
  "E_VALIDATION_ERROR",
  "E_FIELD_MISSING",
  "E_EMAIL_SENDING_NOT_READY",
  "E_RECIPIENT_PLAN_RESTRICTED",
  "E_ACCOUNT_SUSPENDED",
  "E_RATE_LIMIT_EXCEEDED",
  "E_DAILY_LIMIT_EXCEEDED",
]);

function failedOutcome(error: unknown): DeliveryOutcome {
  if (error instanceof TypeError) return "refused";
  const code = String((error as { code?: unknown } | null)?.code);
  if (UNDELIVERABLE.has(code)) return "undeliverable";
  return REFUSED.has(code) || code.startsWith("E_SENDER_") ? "refused" : "unclear";
}

/** Sends codes with Cloudflare Email Sending. */
export function cloudflareEmailDelivery(
  email: SendEmail,
  sender: LoginEmailSender,
): LoginCodeDelivery {
  return {
    async deliver(to, code) {
      try {
        await email.send({
          to,
          from: { email: sender.address, name: sender.name },
          ...loginEmail(code),
        });
        return "sent";
      } catch (error) {
        return failedOutcome(error);
      }
    },
  };
}

/** The login email: no images, links or tracking. */
function loginEmail(code: string) {
  const shown = spacedCode(code);
  const paragraphs = [
    `Skriv in koden på sidan där du bad om den. Den gäller i ${LOGIN_CODE_MINUTES} minuter.`,
    "Var det inte du? Då kan du strunta i det här mejlet.",
    "Det här mejlet går inte att svara på.",
  ];
  return {
    subject: `Din kod till Åkle: ${shown}`,
    text: `Din kod till Åkle: ${shown}\n\n${paragraphs.join("\n\n")}\n`,
    html: `<!doctype html><html lang="sv"><body><p>Din kod till Åkle:</p><p style="font-size:2em"><strong>${shown}</strong></p>${paragraphs.map((paragraph) => `<p>${paragraph}</p>`).join("")}</body></html>`,
  };
}
