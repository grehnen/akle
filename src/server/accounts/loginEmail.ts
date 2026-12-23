import type { LoginEmailSender } from "../../accounts/loginEmailSender";

/**
 * What came of sending a login code: `undeliverable` when this address can't get mail, whoever
 * asks, and `unavailable` when nothing can be sent right now.
 */
export type DeliveryOutcome = "sent" | "undeliverable" | "unavailable";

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
        const suppressed = (error as { code?: unknown } | null)?.code === "E_RECIPIENT_SUPPRESSED";
        return suppressed ? "undeliverable" : "unavailable";
      }
    },
  };
}

/** The login email: no images, links or tracking. */
function loginEmail(code: string) {
  const shown = spacedCode(code);
  const instructions =
    "Skriv in koden på sidan där du bad om den. Den gäller i 10 minuter. Var det inte du? Då kan du strunta i det här mejlet.";
  return {
    subject: `Din kod till Åkle: ${shown}`,
    text: `Din kod till Åkle: ${shown}\n\n${instructions}\n`,
    html: `<!doctype html><html lang="sv"><body><p>Din kod till Åkle:</p><p style="font-size:2em"><strong>${shown}</strong></p><p>${instructions}</p></body></html>`,
  };
}
