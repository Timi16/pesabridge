import Link from "next/link";
import { Dashed, Logo, Ring, Solid } from "@/components/bits";
import { Features, FlagStrip, HeroCalculator, Reviews } from "@/components/Landing";

export default function Home() {
  return (
    <main id="top">
      <section className="wrap hero">
        <div>
          <p className="kick">From any Stellar wallet to <b style={{ color: "var(--ink)" }}>M-Pesa</b></p>
          <h1>Turn <span className="aurora aurora-text">USDC</span> into shillings.</h1>
          <p className="lead">Hold dollars anywhere. Cash out to a phone in Kenya, and see the rate, the fee and the shillings first.</p>
          <div className="row"><Link className="btn" href="/app">Open app</Link><a className="btn ghost" href="#does">How it works</a></div>
        </div>
        <HeroCalculator />
      </section>
      <FlagStrip />
      <Features />
      <section className="phone-sec dark">
        <div className="wrap">
          <div className="copy">
            <h2>Know where your money is, <span className="aurora-text" style={{ backgroundImage: "linear-gradient(120deg,#8B8CFF,#45A9F7,#35D6A0,#FBD02C)", backgroundSize: "200% 100%" }}>every step</span></h2>
            <p>Close the tab and come back. Your withdrawal keeps going, and every status says who it came from.</p>
            <Link className="btn light" href="/app">Open app</Link>
          </div>
          <div className="mock" aria-hidden="true"><div><div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}><Logo size="30px" gap="#fff" /><span className="q">PB-7K3M9QX2TD</span></div>
            <div><span className="q">Processing</span><div style={{ fontWeight: 600, fontSize: 36, lineHeight: 1.15, letterSpacing: "-0.03em" }}>10.00 USDC</div><span className="q">about 1,288 KES</span></div>
            <div className="box"><div><Solid size={18} />Verified on Stellar</div><div><Dashed size={18} />Sandbox accepted</div><div><Ring size={18} />Waiting for a result</div></div>
          </div></div></div>
        </div>
      </section>
      <Reviews />
      <section className="wrap faq" id="questions">
        <h2 className="h2">Straight answers</h2>
        <div>
          <article><h3>Can I use it today?</h3><p>You can try all of it. It is a prototype that runs on test funds, so no real money moves yet.</p></article>
          <article><h3>What does Completed mean?</h3><p>Stellar proves the USDC arrived, and the payout service reports success. We never show one as the other.</p></article>
          <article><h3>What if no answer comes back?</h3><p>Your USDC stays where it is and the withdrawal goes to review. Refunding early could pay you twice.</p></article>
        </div>
      </section>
      <section className="cta dark">
        <Logo size="clamp(140px, 15vw, 210px)" gap="#111112" />
        <h2>Dollars in.<br /><span>Shillings out.</span></h2>
        <Link className="btn light" href="/app">Open app</Link>
      </section>
    </main>
  );
}
