import { type ReactNode, useEffect, useRef, useState } from "react";
import { AppLink } from "./AppLink";
import { SETTINGS_PATH } from "./paths";
import { LAST_CHANGED } from "./privacyNoticeDate";
import { YourData, type YourDataDevice } from "./YourData";
import "./PrivacyNotice.css";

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
 * sends, who sees it, how long it's kept and how to take it back, all before anyone joins. What
 * only an account adds has a section of its own, so that nobody else has to read it.
 */
export function PrivacyNotice({ device }: { device?: YourDataDevice } = {}) {
  return (
    <article className="privacy-notice" aria-labelledby="privacy-heading">
      <h2 id="privacy-heading">Integritetspolicy</h2>
      <p className="privacy-changed">
        Senast ändrad <time dateTime={LAST_CHANGED.date}>{LAST_CHANGED.text}</time>
      </p>
      <p className="privacy-intro">
        Åkle fungerar utan konto. Dina resor, din svit och din statistik sparas då bara i
        webbläsaren på din enhet. Global statistik och topplistor är frivilliga: först när du väljer{" "}
        <em>Gå med</em> eller skapar ett konto skickas dina resultat till Åkles server, och spelet
        fungerar likadant utan. Här står vad det innebär. Det som bara gäller konton står under{" "}
        <em>Om du skapar ett konto</em>.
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
            exempel om du kom fram, antal gissningar, poäng, tid och ledtrådar. Vilka kommuner du
            gissade på sparas bara om du har ett konto, och bara för dagliga resor.
          </li>
          <li>ditt smeknamn, om du har valt ett</li>
        </ul>
        <p>
          Åkle sparar inga IP-adresser och använder inga kakor, förutom en nödvändig kaka om du
          loggar in på ett konto.
        </p>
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
          smeknamn kan du ändra eller ta bort på topplistorna när du vill. Har du ett konto gör du
          det på kontosidan i stället.
        </p>
        <p>
          Har du tappat bort enheten men sparat ditt ID kan du mejla det till adressen under{" "}
          <em>Vem ansvarar?</em>, så exporterar eller raderar vi dina uppgifter inom en månad.
        </p>
      </PrivacySection>

      <AccountSection />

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

/** What an account adds to the rest of the notice: checked against `migrations/`, from 0005 on. */
function AccountSection() {
  return (
    <PrivacySection title="Om du skapar ett konto">
      <p>
        Ett konto är frivilligt. När du skapar ett går du också med i global statistik och
        topplistor. Det som står ovan om dina resultat gäller då också, men de hör till kontot i
        stället för till ett spelar-ID på enheten. Det här tillkommer.
      </p>
      <p>
        När du loggar in läggs det du har spelat klart på enheten till i kontot. Har kontot redan
        ett resultat för samma resa gäller det. Har enheten haft ett annat konto frågar appen först.
      </p>

      <h4>Det här sparar servern</h4>
      <ul>
        <li>en hash av din mejladress, aldrig själva adressen</li>
        <li>
          ditt användarnamn, också i en förenklad form så att inga två namn blir för lika, när
          kontot skapades och vilket datum den här texten hade när du godkände den
        </li>
        <li>en hash av varje spelar-ID som har slagits ihop med kontot</li>
        <li>
          dina färdigspelade dagliga resor, så att statistiken och sviten blir likadana på alla dina
          enheter och du kan se dagens resa på dem alla: resans nummer, vilka kommuner du gissade
          på, en färgmarkering för varje gissning, antal ledtrådar och hur det gick, och hur många
          gånger listan har ändrats
        </li>
        <li>
          för varje webbläsare där du är inloggad: en hash av kakans innehåll, när du loggade in,
          när inloggningen senast förnyades och när den går ut
        </li>
        <li>
          för varje passkey du lägger till: dess ID och publika nyckel, en räknare, hur den kan nås
          (till exempel på enheten eller via USB) och när den skapades och senast användes. Ditt
          fingeravtryck, ditt ansikte och din PIN-kod skickas aldrig till Åkle.
        </li>
        <li>medan du lägger till en passkey: en hash av en engångskod och när den går ut</li>
        <li>
          dina vänner, dina vänförfrågningar och din vänlänk, med när ni blev vänner, när en
          förfrågan skickades eller nekades och när länken går ut
        </li>
        <li>
          vem som får se vad på din profil, och när du svarade på frågan om det eller skapade kontot
        </li>
        <li>om du tar emot vänförfrågningar</li>
      </ul>
      <p>
        Uppgifterna används bara till att logga in dig, synka din statistik, hålla reda på dina
        vänner, visa din profil för dem du har valt och visa global statistik och topplistor. När du
        väljer <em>Skapa konto och gå med</em> samtycker du till det. Hade du redan ett konto när
        profilerna kom frågar appen dig först, och tills du har svarat ser andra bara ditt
        användarnamn på din profil. Konton är, precis som global statistik, till för dig som är 13
        år eller äldre.
      </p>

      <h4>Mejladressen och koden</h4>
      <p>
        När du ber om en kod lämnar Åkle adressen till Cloudflare, som skickar mejlet. En hash av
        adressen sparas redan då, även om du aldrig skapar något konto, tillsammans med en hash av
        koden, när den skickades och hur många gånger någon har försökt använda den.
      </p>
      <p>
        Adressen går inte att läsa ut ur hashen. Men den som kan läsa databasen och redan känner
        till din adress kan kontrollera om den finns där, så vi behandlar hashen som en
        personuppgift. Eftersom vi inte har själva adressen kan vi inte höra av oss till dig, till
        exempel innan ett oanvänt konto raderas.
      </p>
      <p>
        I Cloudflares logg över skickade mejl kan {CONTROLLER} se adressen och ämnesraden, med
        koden, i upp till 31 dagar. Går ett mejl inte att leverera, eller anmäls det som skräppost,
        kan Cloudflare spara adressen i en spärrlista, ibland utan slutdatum. Att databaserna finns
        inom EU gäller inte mejlen: Cloudflare kan behandla mejladressen utanför EU. Överföringar
        till USA stöder sig på EU:s och USA:s ramverk för dataskydd (Data Privacy Framework), och
        andra på EU-kommissionens standardavtalsklausuler.
      </p>
      <p>
        För att stoppa missbruk räknar servern hur ofta samma IP-adress ber om en kod, prövar en kod
        eller börjar logga in med en passkey. Räkningen finns bara i serverns arbetsminne, tills den
        rensas eller servern startar om. IP-adressen skrivs aldrig till databasen.
      </p>
      <p>
        Det här stöder sig inte på ditt samtycke utan på vårt berättigade intresse av att kunna
        skicka koder och stoppa missbruk (artikel 6.1 f i dataskyddsförordningen). Du har rätt att
        invända mot det.
      </p>

      <h4>Kakan och webbläsarens lagring</h4>
      <p>
        Kakan håller dig inloggad och används inte till något annat. Den gäller i ett år efter ditt
        senaste besök, eller tills du loggar ut.
      </p>
      <p>
        I webbläsaren sparas också kontots ID och användarnamn, ett slumpat ID för inloggningen, som
        aldrig skickas, hur långt enheten har synkat och om topplistorna ska visa alla eller bara
        vänner. Medan du loggar in sparar fliken ett inloggnings-ID, en tid och ibland ett
        föreslaget användarnamn, tills inloggningen är klar eller fliken stängs. Öppnar du någons
        vänlänk sparar fliken länkens kod, tills du har svarat eller fliken stängs.
      </p>
      <p>
        En passkey sparas av enheten eller din lösenordshanterare, med kontots ID och användarnamn.
        Där ligger den kvar tills du tar bort den där, även om du tar bort den från kontot eller
        raderar kontot.
      </p>
      <p>
        När du loggar ut finns statistiken kvar på enheten, även det som kom från dina andra enheter
        och vilka kommuner du gissade på, och en daglig resa som du har börjat på räknas för den som
        spelar klart den. Enheten minns också vilket konto du hade. Tänk på det om du delar enheten
        med någon. Har du valt <em>Håll isär</em> får enheten i stället tillbaka det som har legat
        undansparat i webbläsaren: sin egen statistik, sitt spelar-ID, en daglig resa som inte var
        färdigspelad och vilket konto den hade innan.
      </p>

      <h4>Din profil</h4>
      <p>
        Varje konto har en profil med en egen adress. Alla som öppnar den ser ditt användarnamn. För
        var och en av de här sakerna väljer du om den syns bara för dig, för dina vänner eller för
        alla:
      </p>
      <ul>
        <li>
          din statistik: samma siffror som under <em>Statistik</em> i spelet, även din nuvarande
          svit
        </li>
        <li>
          hur det gick på dina 10 senaste dagliga resor och hur många ledtrådar du tog, men aldrig
          vilka kommuner du gissade på. Dagens resa är inte med.
        </li>
      </ul>
      <p>
        När du skapar ett konto, eller svarar ja på frågan om din profil, syns allt detta för dina
        vänner men inte för andra, tills du ändrar det.
      </p>
      <p>
        Den som ser dina senaste dagliga resor kan ofta räkna ut din svit, även om du döljer din
        statistik. Statistiken räknar med dagens resa så snart den har synkats. Den som följer
        statistiken kan därför räkna ut hur det gick för dig i dag.
      </p>
      <p>
        Väljer du <em>Alla</em> syns det för alla som öppnar sidan, även utan konto. Vi ber
        sökmotorer att inte ta med profiler, men vi kan inte hindra någon från att spara eller
        sprida det de ser.
      </p>
      <p>
        Profilen bygger på de resor som har synkats till kontot. Den som inte får se något får bara
        veta att profilen är privat, inte varför.
      </p>
      <p>
        Du ändrar vem som ser vad på kontosidan, och det gäller direkt. Byter du användarnamn slutar
        den gamla adressen att fungera. Tar någon annan namnet leder den till deras profil.
      </p>

      <h4>Vad andra spelare ser</h4>
      <ul>
        <li>
          Ditt användarnamn står vid dina resultat på topplistorna. Med ett konto kan du inte vara{" "}
          <em>Anonym</em>. Namnet är understruket där och leder till din profil, så att andra ser
          att det hör till ett konto. Ett smeknamn får vara likadant som ditt användarnamn, men
          stryks inte under.
        </li>
        <li>
          Den som kan ditt användarnamn kan öppna din profil och skicka en vänförfrågan till dig,
          och ser då att namnet finns. Ni blir vänner först om du säger ja. Säger du nej får den
          andra inte veta det, utan ser att förfrågan väntar.
        </li>
        <li>
          Du kan välja att inte ta emot vänförfrågningar. Då står det på din profil, och den som
          försöker skicka en förfrågan får veta det. Din vänlänk fungerar ändå.
        </li>
        <li>
          Alla som har din vänlänk ser ditt användarnamn. Den som är inloggad kan också bli din vän
          direkt, utan att du godkänner det. Länken gäller i 7 dagar, och du kan stänga den
          tidigare.
        </li>
        <li>
          Vänner ser varandras användarnamn i sina vänlistor och kan visa topplistor med bara
          vänner. Där ser de inga resultat som inte också finns på de vanliga topplistorna. På din
          profil ser de det du visar för vänner eller för alla.
        </li>
        <li>Ingen annan spelare ser din mejladress eller hashen av den.</li>
      </ul>

      <h4>Hur länge kontot sparas</h4>
      <ul>
        <li>
          Kontot sparas så länge du använder det. Varje gång en inloggad enhet når Åkles server
          räknas som användning. Har du inte använt det på två år raderas det automatiskt, med allt
          som hör till det.
        </li>
        <li>
          Raderar du kontot raderas samma uppgifter direkt, och du försvinner från topplistorna och
          från dina vänners listor. Dina resultat på dagliga resor räknas ändå kvar som anonyma
          siffror, och raderade uppgifter kan finnas i säkerhetskopiorna i upp till 30 dagar.
        </li>
        <li>
          Uppgifterna om en kod raderas inom tre dagar. Raderar du kontot tas hashen av adressen
          bort från dem direkt.
        </li>
        <li>
          Byter du mejladress ersätts hashen av den gamla direkt. Uppgifterna om koder till den
          gamla raderas inom tre dagar, även om du raderar kontot.
        </li>
        <li>
          Inloggningar, vänlänkar och påbörjade försök att lägga till en passkey som har gått ut
          raderas inom ett dygn.
        </li>
        <li>
          Säger du nej till en vänförfrågan sparas det så länge båda kontona finns, så att samma
          person inte kan fråga dig igen. Det tas bort om ni blir vänner ändå.
        </li>
        <li>
          Statistiken på dina enheter finns kvar när kontot är raderat, tills du rensar webbläsarens
          lagring. Har du valt <em>Håll isär</em> får enheten i stället tillbaka sin egen. Annars
          minns enheten du raderade kontot på att den har haft ett konto, men inte vilket. En
          passkey finns kvar på din enhet eller i din lösenordshanterare, med kontots ID och ett
          användarnamn, tills du tar bort den där.
        </li>
        <li>Mejl om ditt konto raderas när vi har svarat på din begäran.</li>
      </ul>

      <h4>Exportera, ändra och radera</h4>
      <p>
        På <AppLink href={SETTINGS_PATH}>kontosidan</AppLink> kan du byta användarnamn och
        mejladress, välja vem som ser vad på din profil och om du tar emot vänförfrågningar,
        exportera dina uppgifter som en JSON-fil och radera kontot. Det går inte att lämna global
        statistik och ha kvar kontot: vill du ta tillbaka ditt samtycke raderar du det.
      </p>
      <p>
        Exporten har med allt som servern har sparat om kontot, även vänförfrågningar du har sagt
        nej till, utom det här: hashen av kakans innehåll, uppgifterna om mejlade koder, påbörjade
        försök att lägga till en passkey och vänförfrågningar du har tagit bort. När koderna
        skickades och användes får du veta om du mejlar.
      </p>
      <p>
        Har någon annan sagt nej till din förfrågan står den som väntande i exporten. Tar du bort en
        förfrågan som den andra har sagt nej till finns den kvar på servern, men den syns varken för
        dig eller i exporten.
      </p>
      <p>
        Kan du inte logga in, eller går det inte att radera kontot på kontosidan, mejlar du till
        adressen under <em>Vem ansvarar?</em>. Vem som helst kan förfalska en avsändare, så vi
        skriver först till kontots adress och väntar på ditt svar. Vi ber aldrig om en
        inloggningskod.
      </p>
    </PrivacySection>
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
