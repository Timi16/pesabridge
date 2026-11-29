export const metadata = { title: "Help centre" };
export default function Help() {
  return (
    <main className="prose">
      <h1>Help centre</h1>
      <h2>Getting started</h2>
      <ul><li>Set your Stellar wallet to Testnet, then press Connect wallet.</li><li>No wallet? Choose the test wallet in the list. It lives in your browser.</li><li>Press Get test USDC. You sign once.</li></ul>
      <h2>What the statuses mean</h2>
      <ul>
        <li>Initiated: created, waiting for you to sign.</li><li>Pending: sent to Stellar, not verified yet.</li><li>Processing: verified on Stellar, waiting for the payout.</li>
        <li>Completed: verified on Stellar, and the payout service reported success.</li><li>Failed: the payment or the payout did not work.</li><li>Expired: it ran out of time.</li><li>Cancelled: stopped before it finished.</li>
      </ul>
      <h2>My payout failed</h2><p>We return the USDC to the wallet that sent it and show you the return transaction.</p>
      <h2>Nothing came back</h2><p>The withdrawal goes to review and the USDC is held. The payout might still go through, so refunding early could pay you twice.</p>
      <h2>I paid the wrong amount, or twice</h2><p>It is not applied. Anything from 0.01 USDC up is sent back to the wallet it came from.</p>
    </main>
  );
}
