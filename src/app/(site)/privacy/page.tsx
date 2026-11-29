export const metadata = { title: "Privacy" };
export default function Privacy() {
  return (
    <main className="prose">
      <h1>Privacy</h1>
      <p>This describes what the prototype does. It is not a legal policy.</p>
      <ul>
        <li>We store your Stellar address, the phone number you type, amounts, and the history of each withdrawal.</li>
        <li>Only the wallet that made a withdrawal can see it here. Lists show the number partly hidden.</li>
        <li>When the Daraja sandbox is switched on, the phone number is sent to Safaricom&apos;s sandbox. Use test numbers.</li>
        <li>Stellar transactions are public, including your address and the withdrawal reference.</li>
        <li>The session is kept in this browser tab. There are no advertising or tracking scripts.</li>
      </ul>
    </main>
  );
}
