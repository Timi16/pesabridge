import Link from "next/link";
import { Brand } from "@/components/bits";
import { Footer } from "@/components/Footer";

export default function Site({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="top"><div className="wrap"><Brand /><Link href="/app" className="pill">Open app</Link></div></header>
      {children}
      <Footer />
    </>
  );
}
