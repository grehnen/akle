/**
 * The privacy notice's Dina data section: what Åkle's server holds for this device's player.
 * Until a device can join, it never has a player ID, so the server has nothing on it.
 */
export function YourData() {
  return (
    <section className="privacy-section" aria-labelledby="privacy-your-data">
      <h3 id="privacy-your-data">Dina data</h3>
      <p>Du har inte gått med, så Åkles server har inga uppgifter om dig.</p>
    </section>
  );
}
