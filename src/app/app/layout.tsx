import type { Metadata } from "next";
import { AppHeader } from "@/components/AppHeader";
import { WalletProvider } from "@/components/Wallet";

export const metadata: Metadata = { title: "App" };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <WalletProvider>
      <AppHeader />
      <main>{children}</main>
    </WalletProvider>
  );
}
