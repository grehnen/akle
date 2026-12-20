import type { ReactNode } from "react";
import { YourData, type YourDataDevice } from "./YourData";
import "./PrivacyNotice.css";

export const PRIVACY_PATH = "/integritet";

/** When the notice's wording last changed: bump both with every change to the text. */
const LAST_CHANGED = { date: "2026-12-20", text: "20 december 2026" };

/** Who answers for the data: a placeholder until launch, like the address below. */
const CONTROLLER = "[namn fylls i före lansering]";

/** A placeholder until Åkle has its own address, which must be in place before launch. */
const CONTACT_EMAIL = "integritet@akle.invalid";

const IMY_URL = "https://www.imy.se/";

/**
 * The privacy notice at /integritet, in Swedish: what joining global statistik and topplistor
 * sends, who sees it, how long it's kept and how to take it back, all before anyone joins.
 */
export function PrivacyNotice({ device }: { device?: YourDataDevice } = {}) {
  const email = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

  return (
    <article className="privacy-notice" aria-labelledby="privacy-heading">
      <h2 id="privacy-heading">Integritet</h2>
      <p className="privacy-changed">
        Senast ändrad <time dateTime={LAST_CHANGED.date}>{LAST_CHANGED.text}</time>
      </p>
      <p className="privacy-intro">
        Åkle fungerar utan konto. Dina resor, din svit och din statistik sparas bara i webbläsaren
        på din enhet. Global statistik och topplistor är frivilliga: först när du väljer{" "}
        <em>Gå med</em> skickas dina resultat till Åkles server. Här står vad det innebär.
      </p>

      <PrivacySection title="Vem ansvarar?">
        <p>
          Åkle är ett hobbyprojekt. Personuppgiftsansvarig är {CONTROLLER}. Frågor om dina uppgifter
          och begäranden om dem mejlar du till {email}.
        </p>
      </PrivacySection>

      <PrivacySection title="Vad sparas och varför?">
        <p>
          När du går med skapar appen ett slumpmässigt spelar-ID på din enhet och skickar det med
          allt den hämtar eller skickar. Servern sparar inte själva ID:t, bara en hash av det. För
          varje spelare sparas:
        </p>
        <ul>
          <li>en hash av ditt spelar-ID</li>
          <li>när du först och senast använde global statistik eller topplistor</li>
          <li>
            dina resultat för varje daglig resa, fri resa och resplan, som servern räknar fram: till
            exempel om du kom fram, hur många gissningar det blev, poäng, tid och ledtrådar. Själva
            gissningarna sparas inte.
          </li>
          <li>ditt smeknamn, om du sparar ett</li>
        </ul>
        <p>Åkle sparar inga IP-adresser och använder inga kakor.</p>
        <p>
          Cloudflare, som driver servern, räknar anrop till <code>/api/</code> per IP-adress för att
          begränsa hur många som kan göras, och loggar spärrade anrop med IP-adressen i upp till 31
          dagar.
        </p>
        <p>
          Uppgifterna används bara till global statistik och topplistor, och bara med ditt samtycke
          (artikel 6.1 a i dataskyddsförordningen). Att välja <em>Gå med</em> är samtycket till att
          dina resultat skickas, även de du redan har spelat. Att spara ett smeknamn är ett eget
          samtycke till att visas med det på topplistorna.
        </p>
        <p>
          Ändras bara formuleringarna här ändras datumet överst. Ska uppgifterna användas till något
          nytt frågar appen dig först.
        </p>
      </PrivacySection>

      <PrivacySection title="Vem ser vad?">
        <ul>
          <li>
            Alla som spelar en daglig resa ser hur resultaten på den fördelar sig, som anonyma
            siffror. Ingen ser vem som fick vilket resultat.
          </li>
          <li>
            Alla som har länken till en fri resa eller en resplan ser dess topplista, med ditt
            resultat under ditt smeknamn eller som <em>Anonym</em>.
          </li>
          <li>Ingen annan spelare ser ditt spelar-ID.</li>
          <li>
            Cloudflare behandlar uppgifterna åt Åkle, som personuppgiftsbiträde, i databaser inom
            EU.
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
        <ul>
          <li>
            Du kan när som helst ta tillbaka ditt samtycke genom att lämna global statistik under{" "}
            <em>Dina data</em> nedan. Det påverkar inte det som skett innan dess.
          </li>
          <li>
            Du har rätt att få veta vilka uppgifter Åkle har om dig och få en kopia av dem, att få
            dem rättade eller raderade och att få ta med dem i ett maskinläsbart format. Under{" "}
            <em>Dina data</em> kan du exportera dem som en JSON-fil och radera dem, och ditt
            smeknamn kan du ändra eller ta bort när du vill.
          </li>
          <li>
            Har du tappat bort enheten men sparat ditt ID kan du mejla det till {email}, så
            exporterar eller raderar vi dina uppgifter inom en månad.
          </li>
          <li>
            Tycker du att Åkle hanterar dina uppgifter fel kan du klaga hos{" "}
            <a href={IMY_URL} target="_blank" rel="noreferrer">
              Integritetsskyddsmyndigheten (IMY)
            </a>
            .
          </li>
        </ul>
      </PrivacySection>

      <PrivacySection title="Bra att veta">
        <ul>
          <li>
            Det är frivilligt att gå med. Spelet och din egen statistik fungerar likadant utan.
          </li>
          <li>Global statistik och topplistor är till för dig som är 13 år eller äldre.</li>
          <li>
            Ditt spelar-ID finns bara i webbläsaren på den här enheten. Rensar du webbläsarens
            lagring eller byter enhet blir du en ny spelare.
          </li>
        </ul>
      </PrivacySection>

      <YourData device={device} />
    </article>
  );
}

function PrivacySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="privacy-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
