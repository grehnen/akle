import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PrivacyNotice } from "./PrivacyNotice";

const text = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("the privacy notice", () => {
  test("is titled Integritetspolicy and says when it last changed", () => {
    const markup = renderToStaticMarkup(<PrivacyNotice />);

    expect(markup).toMatch(/<h2[^>]*>Integritetspolicy<\/h2>/);
    expect(markup).toMatch(/Senast ändrad <time dateTime="\d{4}-\d{2}-\d{2}">/i);
  });

  test("says a player who hasn't joined has nothing on Åkle's server", () => {
    const markup = renderToStaticMarkup(<PrivacyNotice />);

    expect(markup).toMatch(/<h3[^>]*>Din data<\/h3>/);
    expect(text(markup)).toContain(
      "Du har inte gått med, så Åkles server har inga uppgifter om dig.",
    );
  });

  test("has a section for each thing a player should know before joining, in order", () => {
    const markup = renderToStaticMarkup(<PrivacyNotice />);
    const headings = [...markup.matchAll(/<h3[^>]*>([^<]*)<\/h3>/g)].map(([, heading]) => heading);

    expect(headings).toEqual([
      "Vem ansvarar?",
      "Vad sparas och varför?",
      "Vem ser vad?",
      "Hur länge sparas uppgifterna?",
      "Dina rättigheter",
      "Bra att veta",
      "Din data",
    ]);
  });

  test("says how long the data is kept, word for word as decided", () => {
    const markup = renderToStaticMarkup(<PrivacyNotice />);

    expect(text(markup)).toContain(
      [
        "Hur länge sparas uppgifterna?",
        "Dina resultat och ditt smeknamn sparas så länge du använder global statistik eller topplistor. Varje gång appen hämtar eller skickar något med ditt ID räknas som användning.",
        "Har du inte använt dem på 12 månader raderas ditt ID, ditt smeknamn och alla dina resultat automatiskt, och du försvinner från topplistorna.",
        "Lämnar du global statistik raderas samma uppgifter direkt.",
        "Dina resultat på dagliga resor finns ändå kvar i den globala statistiken som anonyma siffror, till exempel att en spelare till klarade Resa #12 på +2. De går inte att koppla till dig eller ditt ID.",
        "Raderade uppgifter kan finnas kvar i databasens säkerhetskopior i upp till 30 dagar.",
        "Mejl med ditt ID raderas när vi har svarat på din begäran.",
      ].join(" "),
    );
  });

  test("says joining also sends what was already played on the device", () => {
    expect(text(renderToStaticMarkup(<PrivacyNotice />))).toContain(
      "Den skickar då också resultaten av allt du redan har spelat klart på enheten: dagliga resor och sparade fria resor och resplaner.",
    );
  });

  test("says no IP addresses or cookies are stored, that Cloudflare limits calls per IP address and uses IP addresses itself", () => {
    const markup = renderToStaticMarkup(<PrivacyNotice />);
    const notice = text(markup);

    expect(notice).toContain("Åkle sparar inga IP-adresser och använder inga kakor.");
    expect(notice).toContain(
      "Cloudflare, som driver servern, tar emot din IP-adress när sidan och svaren skickas till dig, men Åkle loggar inga anrop. För att stoppa missbruk begränsar Cloudflare hur många anrop som kan göras från samma IP-adress på kort tid. Cloudflare får också använda IP-adresser för att skydda sina tjänster mot attacker, enligt Cloudflares integritetspolicy",
    );
    expect(markup).toContain('href="https://www.cloudflare.com/privacypolicy/"');
    expect(notice).not.toContain("31 dagar");
    expect(notice).toContain("IMY");
    expect(notice).toContain("13 år");
  });

  test("shows Visa e-postadress in place of the contact address, which isn't in the markup", () => {
    const markup = renderToStaticMarkup(<PrivacyNotice />);

    expect(markup).toMatch(/<button[^>]*>Visa e-postadress<\/button>/);
    expect(markup).not.toContain("mailto:");
    expect(markup).not.toMatch(/[\w.-]+@[\w-]+\.\w+/);
  });
});
