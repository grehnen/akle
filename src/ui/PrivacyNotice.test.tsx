import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { INVITE_DAYS } from "../api/accountContract";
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
      "Om du skapar ett konto",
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

  test("says what an emailed code leaves with Cloudflare, outside the EU, and on what basis", () => {
    const notice = text(renderToStaticMarkup(<PrivacyNotice />));

    expect(notice).toContain("se adressen och ämnesraden, med koden, i upp till 31 dagar.");
    expect(notice).toContain(
      "Cloudflare kan behandla mejladressen utanför EU. Överföringar till USA stöder sig på EU:s och USA:s ramverk för dataskydd (Data Privacy Framework), och andra på EU-kommissionens standardavtalsklausuler.",
    );
    expect(notice).toContain(
      "vårt berättigade intresse av att kunna skicka koder och stoppa missbruk (artikel 6.1 f i dataskyddsförordningen). Du har rätt att invända mot det.",
    );
  });

  test("says no IP addresses are stored and no cookie without an account, that Cloudflare limits calls per IP address and uses IP addresses itself", () => {
    const markup = renderToStaticMarkup(<PrivacyNotice />);
    const notice = text(markup);

    expect(notice).toContain(
      "Åkle sparar inga IP-adresser och använder inga kakor, förutom en nödvändig kaka om du loggar in på ett konto.",
    );
    expect(notice).toContain(
      "Cloudflare, som driver servern, tar emot din IP-adress när sidan och svaren skickas till dig, men Åkle loggar inga anrop. För att stoppa missbruk begränsar Cloudflare hur många anrop som kan göras från samma IP-adress på kort tid. Cloudflare får också använda IP-adresser för att skydda sina tjänster mot attacker, enligt Cloudflares integritetspolicy",
    );
    expect(markup).toContain('href="https://www.cloudflare.com/privacypolicy/"');
    // Only the log of sent emails is kept that long, not one of calls.
    expect(notice.slice(0, notice.indexOf("Mejladressen och koden"))).not.toContain("31 dagar");
    expect(notice).toContain("IMY");
    expect(notice).toContain("13 år");
  });

  describe("on accounts", () => {
    const notice = text(renderToStaticMarkup(<PrivacyNotice />));

    test.each([
      ["the hash of the address", "en hash av din mejladress, aldrig själva adressen"],
      ["that a known address can be checked", "redan känner till din adress kan kontrollera"],
      ["that asking for a code is enough", "även om du aldrig skapar något konto"],
      ["who sends the mail", "lämnar Åkle adressen till Cloudflare, som skickar mejlet"],
      ["the suppression list", "kan Cloudflare spara adressen i en spärrlista"],
      ["merged player IDs", "en hash av varje spelar-ID som har slagits ihop med kontot"],
      [
        "the synced history",
        "resans nummer, vilka kommuner du gissade på, en färgmarkering för varje gissning, antal ledtrådar",
      ],
      [
        "that only an account keeps guesses",
        "Vilka kommuner du gissade på sparas bara om du har ett konto, och bara för dagliga resor.",
      ],
      ["passkeys", "dess ID och publika nyckel, en räknare, hur den kan nås"],
      ["the IP addresses counted", "Räkningen finns bara i serverns arbetsminne"],
      ["the login kept in the tab", "sparar fliken ett inloggnings-ID, en tid och ibland ett"],
      [
        "the invite link kept in the tab",
        "Öppnar du någons vänlänk sparar fliken länkens kod, tills du har svarat eller fliken stängs.",
      ],
      [
        "the passkey kept on the device",
        "En passkey sparas av enheten eller din lösenordshanterare, med kontots ID och användarnamn.",
      ],
      [
        "what stays at sign-out",
        "När du loggar ut finns statistiken kvar på enheten, även det som kom från dina andra enheter och vilka kommuner du gissade på",
      ],
      ["the invite link", `Länken gäller i ${INVITE_DAYS} dagar`],
      ["the codes' cleanup", "Uppgifterna om en kod raderas inom tre dagar."],
      [
        "that the address can be changed, and what is left of the old one",
        "Byter du mejladress ersätts hashen av den gamla direkt. Uppgifterna om koder till den gamla raderas inom tre dagar, även om du raderar kontot.",
      ],
      ["expiry", "Har du inte använt det på två år raderas det automatiskt"],
      [
        "what the export leaves out",
        "utom det här: hashen av kakans innehåll, uppgifterna om mejlade koder, påbörjade försök att lägga till en passkey och vänförfrågningar du har tagit bort.",
      ],
      ["that a declined request reads as waiting", "står den som väntande i exporten"],
      [
        "the stored profile choices",
        "vem som får se vad på din profil, och när du svarade på frågan om det eller skapade kontot",
      ],
      ["the stored choice about friend requests", "om du tar emot vänförfrågningar"],
      [
        "that turned off friend requests show on the profile",
        "Du kan välja att inte ta emot vänförfrågningar. Då står det på din profil",
      ],
      [
        "that accounts from before profiles are asked first",
        "Hade du redan ett konto när profilerna kom frågar appen dig först, och tills du har svarat ser andra bara ditt användarnamn på din profil.",
      ],
      [
        "what a profile can show, and to whom",
        "om den syns bara för dig, för dina vänner eller för alla: din statistik: samma siffror som under Statistik i spelet, även din nuvarande svit hur det gick på dina 10 senaste dagliga resor",
      ],
      [
        "that every profile item starts at friends",
        "syns allt detta för dina vänner men inte för andra, tills du ändrar det.",
      ],
      [
        "that recent trips can give away the streak even with the statistics hidden",
        "Den som ser dina senaste dagliga resor kan ofta räkna ut din svit, även om du döljer din statistik.",
      ],
      [
        "that the statistics can give away today's result",
        "Statistiken räknar med dagens resa så snart den har synkats. Den som följer statistiken kan därför räkna ut hur det gick för dig i dag.",
      ],
      [
        "that anyone includes people without an account",
        "Väljer du Alla syns det för alla som öppnar sidan, även utan konto",
      ],
      ["what friends see", "På din profil ser de det du visar för vänner eller för alla."],
      ["how an emailed request is confirmed", "skriver först till kontots adress och väntar"],
    ])("tells %s", (_, wording) => {
      expect(notice).toContain(wording);
    });

    test("no longer says friends can't see the streak or statistics", () => {
      expect(notice).not.toContain("varken din svit");
    });
  });

  test("shows Visa e-postadress in place of the contact address, which isn't in the markup", () => {
    const markup = renderToStaticMarkup(<PrivacyNotice />);

    expect(markup).toMatch(/<button[^>]*>Visa e-postadress<\/button>/);
    expect(markup).not.toContain("mailto:");
    expect(markup).not.toMatch(/[\w.-]+@[\w-]+\.\w+/);
  });
});
