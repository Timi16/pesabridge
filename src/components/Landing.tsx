"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { reviews } from "@/lib/site";
import { Calculator } from "./Calculator";
import { I, Icon } from "./bits";
import { useRate } from "./useRate";

export function HeroCalculator() {
  const rate = useRate();
  const router = useRouter();
  return <Calculator rate={rate} cta="Withdraw to M-Pesa" via="M-Pesa, once Stellar confirms" feeLabel="Estimated fee, 1%" note="Minimum 1 USDC" onGo={(a) => router.push(`/app?amount=${encodeURIComponent(a)}`)} />;
}

const FLAGS = ["us", "gb", "ke", "ng", "ca", "de", "ke", "ae", "br", "za", "gh", "in"];
const STEP = 124;

/** The bar grows over the rolling flags as the page scrolls. */
export function FlagStrip() {
  const root = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current!;
    const flags = row.current!;
    const imgs = [...flags.querySelectorAll("img")];
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const span = STEP * FLAGS.length;
    let raf = 0, x = 0, last = 0, visible = true;
    const bar = () => {
      const w = innerWidth;
      const grown = Math.min(w * 0.78, w * 0.18 + scrollY * 0.576 * Math.min(1, w / 1000));
      el.style.setProperty("--w", `${Math.max(130, grown)}px`);
    };
    const frame = (t: number) => {
      if (!visible) return;
      const dt = Math.min(50, t - last || 16);
      last = t;
      x = (x + dt * 0.055) % span;
      flags.style.transform = `translate3d(${-x}px,0,0)`;
      const turn = `rotate(${(-x / 52) * (180 / Math.PI)}deg)`;
      for (const i of imgs) i.style.transform = turn;
      raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible && !still) raf = requestAnimationFrame(frame);
    });
    io.observe(el);
    bar();
    addEventListener("scroll", bar, { passive: true });
    addEventListener("resize", bar);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      removeEventListener("scroll", bar);
      removeEventListener("resize", bar);
    };
  }, []);
  return (
    <section className="strip" ref={root} aria-label="From anywhere to Kenya">
      <div className="flags" ref={row} aria-hidden="true">
        {[...FLAGS, ...FLAGS, ...FLAGS].map((f, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={`/flags/${f}.svg`} alt="" width={104} height={104} />
        ))}
      </div>
      <div className="bar aurora"><span style={{ color: "#fff" }}><Icon d={I.right} size={34} /></span></div>
    </section>
  );
}

const CARDS = [
  { t: "Withdraw to M-Pesa", p: "Type an amount and a Kenyan number. You sign once.", d: "M9 2.500H15A2.500 2.500 0 0 1 17 5V19A2.500 2.500 0 0 1 15 21.500H9A2.500 2.500 0 0 1 7 19V5A2.500 2.500 0 0 1 9 2.500M11 18.500H13M12 6V13M9.500 10.500L12 13L14.500 10.500" },
  { t: "Live USDC to KES rate", p: "The rate and every fee are on screen before you agree to anything.", d: "M3 17L9 11L13 14L21 6M15 6H21V12" },
  { t: "Follow both sides", p: "What Stellar verified and what the payout service reported are shown apart.", d: "M6 3.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 1 0 0-5M18 15.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 1 0 0-5M6 8.500V14A4 4 0 0 0 10 18H15.500" },
  { t: "Returned if it fails", p: "A failed payout sends the USDC back to your wallet, with its own hash.", d: I.back },
];

export function Features() {
  const [i, set] = useState(0);
  const router = useRouter();
  return (
    <section className="grid-sec" id="does">
      <div className="wrap feat">
        <div>
          <h2 className="h2">From your wallet to <span className="nowrap">M-Pesa</span>, and nothing hidden between</h2>
          <div className="row">
            <button className="arrow" aria-label="Previous" disabled={i === 0} onClick={() => set(i - 1)}><Icon d={I.left} /></button>
            <button className="arrow on" aria-label="Next" disabled={i === CARDS.length - 1} onClick={() => set(i + 1)}><Icon d={I.right} /></button>
          </div>
        </div>
        <div className="cards" style={{ transform: `translateX(${-308 * i}px)` }}>
          {CARDS.map((c, n) => (
            <article key={c.t} className={n === 0 ? "card dark" : "card"}>
              <i><Icon d={c.d} size={28} w={1.6} /></i>
              <h3>{c.t}</h3>
              <p>{c.p}</p>
              {n === 0 && <a href="/app" onClick={(e) => { e.preventDefault(); router.push("/app"); }}>Try it</a>}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

const initials = (n: string) => n.split(" ").map((x) => x[0]).join("");
function Row({ list, rev }: { list: typeof reviews; rev?: boolean }) {
  return (
    <div className={rev ? "marq rev" : "marq"}>
      {[...list, ...list].map((r, i) => (
        <figure className="review" key={i} aria-hidden={i >= list.length}>
          <blockquote>{r.quote}</blockquote>
          <figcaption>
            <span className="av" style={{ background: r.tone }} aria-hidden="true">{initials(r.who)}</span>
            <span className="who"><b style={{ fontWeight: 600 }}>{r.who}</b><span className="q small">{r.role}</span></span>
            {r.sample && <span className="tag">Sample</span>}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
export function Reviews() {
  return (
    <section className="reviews" id="customers">
      <div className="wrap" style={{ width: "100%" }}><h2 className="h2">What our customers are saying</h2></div>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Row list={reviews.slice(0, 4)} />
        <Row list={reviews.slice(4)} rev />
      </div>
    </section>
  );
}
