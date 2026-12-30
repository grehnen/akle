/** Who login codes are sent from. */
export interface LoginEmailSender {
  address: string;
  name: string;
}

/**
 * Who sends the login codes, on a domain onboarded in Cloudflare Email Sending. Null closes accounts
 * in production: nothing in the game leads to them and no login code can be sent; see
 * docs/runbook.md, "Closing accounts". Read by `cloudflare.config.ts` (under Node), so keep this file
 * free of anything Vite has to build.
 */
export const LOGIN_EMAIL_SENDER: LoginEmailSender | null = {
  address: "inloggning@akle.grehn.net",
  name: "Åkle",
};

/** Who this deploy may send email as, and so whether its Worker gets the `EMAIL` binding: never a preview. */
export function emailBindingSender(
  isPreview: boolean,
  sender: LoginEmailSender | null = LOGIN_EMAIL_SENDER,
): LoginEmailSender | undefined {
  return isPreview ? undefined : (sender ?? undefined);
}
