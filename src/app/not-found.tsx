import Link from "next/link";
import { Brand } from "@/components/bits";

export default function NotFound() {
  return (
    <>
      <header className="top"><div className="wrap"><Brand /><Link href="/app" className="pill">Open app</Link></div></header>
      <main className="prose"><h1>There is nothing here</h1><p>The link may be old or mistyped.</p><div className="row"><Link className="btn" href="/">Go home</Link></div></main>
    </>
  );
}
