export const metadata = { title: "About" };
export default function About() {
  return (
    <main className="prose">
      <h1>About PesaBridge</h1>
      <p>PesaBridge turns USDC on Stellar into an estimated M-Pesa payout in Kenyan shillings. It is a prototype: the USDC is on Stellar Testnet and the payout is a sandbox or a simulation.</p>
      <p>We built it around one rule. A fact is shown as true only by whoever can prove it. Stellar proves that your USDC moved. The payout service can only report what it did, so we show that as a report.</p>
    </main>
  );
}
