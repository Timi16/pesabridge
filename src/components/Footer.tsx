import Link from "next/link";
import { site } from "@/lib/site";
import { Logo } from "./bits";

const X = <><path d="M3 3H8.200L21 21H15.800Z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" /><path d="M4 21L10.700 13.600M13.500 10.400L20 3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></>;
const IG = <><rect x="3" y="3" width="18" height="18" rx="5.5" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" strokeWidth="2" /><circle cx="17.2" cy="6.8" r="1.3" fill="currentColor" /></>;
const LI = <><rect x="2.5" y="2.5" width="19" height="19" rx="3.5" fill="currentColor" /><path d="M7.500 10.500V17M7.500 7V7.200M11.500 17V10.500M11.500 13.500C11.500 11.500 12.700 10.400 14.200 10.400C15.800 10.400 16.600 11.500 16.600 13.300V17" fill="none" stroke="#333336" strokeWidth="2.1" strokeLinecap="round" /></>;

function Social({ href, name, children }: { href: string; name: string; children: React.ReactNode }) {
  const svg = <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">{children}</svg>;
  return href ? <a href={href} aria-label={`PesaBridge on ${name}`} rel="noreferrer" target="_blank">{svg}</a> : <span title={`${name}, coming soon`}>{svg}</span>;
}

const COLS: [string, [string, string][]][] = [
  ["Product", [["Withdraw", "/app"], ["Activity", "/app/activity"], ["What it does", "/#does"], ["Live rate", "/#top"]]],
  ["Company", [["About us", "/about"], ["Contact us", "/contact"]]],
  ["Support", [["Help centre", "/help"], ["Questions", "/#questions"]]],
  ["Legal", [["Privacy policy", "/privacy"], ["Terms of service", "/terms"]]],
];

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="cols">
          <div>
            <span className="brand" style={{ color: "#fff", fontSize: 21 }}><Logo size="34px" gap="#1A1A1B" /><span>PesaBridge</span></span>
            <p>The clear way to turn USDC into shillings.</p>
            <div className="soc">
              <Social href={site.social.x} name="X">{X}</Social>
              <Social href={site.social.instagram} name="Instagram">{IG}</Social>
              <Social href={site.social.linkedin} name="LinkedIn">{LI}</Social>
            </div>
          </div>
          {COLS.map(([t, links]) => (
            <nav key={t} aria-label={t}>
              <h3>{t}</h3>
              {links.map(([n, h]) => <Link key={n} href={h}>{n}</Link>)}
            </nav>
          ))}
        </div>
        <div className="base"><span>© 2026 PesaBridge</span><span>A prototype. Not affiliated with Safaricom or M-Pesa.</span></div>
        <div className="word" aria-hidden="true">PesaBridge</div>
      </div>
    </footer>
  );
}
