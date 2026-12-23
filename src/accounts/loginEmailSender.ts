/** Who login codes are sent from. */
export interface LoginEmailSender {
  address: string;
  name: string;
}

/**
 * PLACEHOLDER: null keeps accounts closed in production: nothing in the game leads to them and no
 * login code can be sent. Set it to an address on a subdomain onboarded in Cloudflare Email Sending
 * to open them; see docs/development.md, "Opening accounts". Read by `cloudflare.config.ts` (under
 * Node), so keep this file free of anything Vite has to build.
 */
export const LOGIN_EMAIL_SENDER: LoginEmailSender | null = null;

/** Who this deploy may send email as, and so whether its Worker gets the `EMAIL` binding: never a preview. */
export function emailBindingSender(
  isPreview: boolean,
  sender: LoginEmailSender | null = LOGIN_EMAIL_SENDER,
): LoginEmailSender | undefined {
  return isPreview ? undefined : (sender ?? undefined);
}
