import { type ReactNode, useEffect, useRef, useState } from "react";
import { YourData, type YourDataDevice } from "./YourData";
import "./PrivacyNotice.css";

export const PRIVACY_PATH = "/integritet";

/** When the notice's wording last changed: bump both with every change to the text. */
export const LAST_CHANGED = { date: "2026-12-23", text: "23 december 2026" };

/** Who answers for the data: the controller, named in the notice. */
const CONTROLLER = "Emil Grehn";

/**
 * The contact address's mailbox, Åkle's own. It's kept apart from the domain and only put together
 * once the player asks for it, so the address appears nowhere as one string for scrapers to find.
 */
const CONTACT_MAILBOX = "akle";

const IMY_URL = "https://www.imy.se/";
const CLOUDFLARE_PRIVACY_URL = "https://www.cloudflare.com/privacypolicy/";

/** The contact address's domain, label by label; see {@link CONTACT_MAILBOX}. */
const CONTACT_DOMAIN_LABELS = ["grehn", "net"];

/**
 * The privacy notice at /integritet, in Swedish: what joining global statistik and topplistor
 * sends, who sees it, how long it's kept and how to take it back, all before anyone joins.
 */
export function PrivacyNotice({ device }: { device?: YourDataDevice } = {}) {
  return (
    <article className="privacy-notice" aria-labelledby="privacy-heading">
      <h2 id="privacy-heading">Integritetspolicy</h2>
      <p className="privacy-changed">
        Senast ändrad <time dateTime={LAST_CHANGED.date}>{LAST_CHANGED.text}</time>
      </p>
      <p className="privacy-intro">
        Åkle fungerar utan konto. Dina resor, din svit och din statistik sparas bara i webbläsaren
        på din enhet. Global statistik och topplistor är frivilliga: först när du väljer{" "}
        <em>Gå med</em> skickas dina resultat till Åkles server, och spelet fungerar likadant utan.
        Här står vad det innebär.
      </p>

      <PrivacySection title="Vem ansvarar?">
        <p>
          Åkle är ett hobbyprojekt, och personuppgiftsansvarig är {CONTROLLER}. Frågor och
          begäranden om dina uppgifter mejlar du till <ContactEmail />.
        </p>
      </PrivacySection>

      <PrivacySection title="Vad sparas och varför?">
        <p>
          När du går med skapar appen ett slumpmässigt spelar-ID på din enhet och skickar med det i
          allt den hämtar från eller skickar till servern. Den skickar då också resultaten av allt
          du redan har spelat klart på enheten: dagliga resor och sparade fria resor och resplaner.
          Servern sparar:
        </p>
        <ul>
          <li>en hash av ditt spelar-ID, aldrig själva ID:t</li>
          <li>när du först och senast använde global statistik eller topplistor</li>
          <li>
            dina resultat på dagliga resor, fria resor och resplaner, som servern räknar fram: till
            exempel om du kom fram, antal gissningar, poäng, tid och ledtrådar. Själva gissningarna
            sparas inte.
          </li>
          <li>ditt smeknamn, om du har valt ett</li>
        </ul>
        <p>Åkle sparar inga IP-adresser och använder inga kakor.</p>
        <p>
          Cloudflare, som driver servern, tar emot din IP-adress när sidan och svaren skickas till
          dig, men Åkle loggar inga anrop. För att stoppa missbruk begränsar Cloudflare hur många
          anrop som kan göras från samma IP-adress på kort tid. Cloudflare får också använda
          IP-adresser för att skydda sina tjänster mot attacker, enligt{" "}
          <a href={CLOUDFLARE_PRIVACY_URL} target="_blank" rel="noreferrer">
            Cloudflares integritetspolicy
          </a>
          .
        </p>
        <p>
          Uppgifterna används bara till global statistik och topplistor, och bara med ditt samtycke
          (artikel 6.1 a i dataskyddsförordningen). När du väljer <em>Gå med</em> samtycker du till
          att dina resultat skickas. Sparar du ett smeknamn samtycker du dessutom till att visas med
          det på topplistorna.
        </p>
      </PrivacySection>

      <PrivacySection title="Vem ser vad?">
        <ul>
          <li>
            Alla som spelar en daglig resa ser hur resultaten fördelar sig, som anonyma siffror, och
            resans topplista, med ditt resultat under ditt smeknamn eller som <em>Anonym</em>.
          </li>
          <li>
            Alla som har länken till en fri resa eller resplan ser samma sak för den: hur resultaten
            fördelar sig och en topplista.
          </li>
          <li>Ingen annan spelare ser ditt spelar-ID.</li>
          <li>
            Cloudflare behandlar uppgifterna åt Åkle som personuppgiftsbiträde, i databaser inom EU.
          </li>
          <li>
            {CONTROLLER} kan läsa databasen för att sköta tjänsten och svara på dina begäranden.
            Uppgifterna säljs inte och lämnas inte ut till någon annan.
          </li>
        </ul>
      </PrivacySection>

      <PrivacySection title="Hur länge sparas uppgifterna?">
        <ul>
          <li>
            Dina resultat och ditt smeknamn sparas så länge du använder global statistik eller
            topplistor. Varje gång appen hämtar eller skickar något med ditt ID räknas som
            användning.
          </li>
          <li>
            Har du inte använt dem på 12 månader raderas ditt ID, ditt smeknamn och alla dina
            resultat automatiskt, och du försvinner från topplistorna.
          </li>
          <li>Lämnar du global statistik raderas samma uppgifter direkt.</li>
          <li>
            Dina resultat på dagliga resor finns ändå kvar i den globala statistiken som anonyma
            siffror, till exempel att en spelare till klarade Resa #12 på +2. De går inte att koppla
            till dig eller ditt ID.
          </li>
          <li>
            Raderade uppgifter kan finnas kvar i databasens säkerhetskopior i upp till 30 dagar.
          </li>
          <li>Mejl med ditt ID raderas när vi har svarat på din begäran.</li>
        </ul>
      </PrivacySection>

      <PrivacySection title="Dina rättigheter">
        <p>Du har rätt att:</p>
        <ul>
          <li>få veta vilka uppgifter Åkle har om dig och få en kopia av dem</li>
          <li>få dem rättade eller raderade</li>
          <li>få ut dem i ett maskinläsbart format</li>
          <li>
            när som helst ta tillbaka ditt samtycke, utan att det påverkar det som redan har skett
          </li>
          <li>
            klaga hos{" "}
            <a href={IMY_URL} target="_blank" rel="noreferrer">
              Integritetsskyddsmyndigheten (IMY)
            </a>{" "}
            om du tycker att Åkle hanterar dina uppgifter fel
          </li>
        </ul>
        <p>
          Under <em>Din data</em> nedan kan du exportera dina uppgifter som en JSON-fil. Där kan du
          också lämna global statistik, vilket raderar dem och tar tillbaka ditt samtycke. Ditt
          smeknamn kan du ändra eller ta bort på topplistorna när du vill.
        </p>
        <p>
          Har du tappat bort enheten men sparat ditt ID kan du mejla det till adressen under{" "}
          <em>Vem ansvarar?</em>, så exporterar eller raderar vi dina uppgifter inom en månad.
        </p>
      </PrivacySection>

      <PrivacySection title="Bra att veta">
        <ul>
          <li>Global statistik och topplistor är till för dig som är 13 år eller äldre.</li>
          <li>
            Ditt spelar-ID finns bara i webbläsaren på den här enheten. Rensar du webbläsarens
            lagring eller byter enhet blir du en ny spelare.
          </li>
          <li>
            Ändras bara formuleringarna här uppdateras datumet överst. Ska uppgifterna användas till
            något nytt frågar appen dig först.
          </li>
        </ul>
      </PrivacySection>

      <YourData device={device} />
    </article>
  );
}

/** The contact address behind _Visa e-postadress_, which gives way to it as a mailto link. */
function ContactEmail() {
  const [address, setAddress] = useState<string>();
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (address) link.current?.focus();
  }, [address]);

  if (!address) {
    return (
      <button
        type="button"
        className="privacy-reveal-email"
        onClick={() => setAddress(contactAddress())}
      >
        Visa e-postadress
      </button>
    );
  }
  return (
    <a ref={link} href={`mailto:${address}`}>
      {address}
    </a>
  );
}

function contactAddress() {
  return [CONTACT_MAILBOX, CONTACT_DOMAIN_LABELS.join(".")].join("@");
}

function PrivacySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="privacy-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
