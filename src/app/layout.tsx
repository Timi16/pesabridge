import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "@fontsource/dela-gothic-one/latin-400.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { default: "PesaBridge: turn USDC into shillings", template: "%s, PesaBridge" },
  description: "Send USDC from a Stellar wallet to an M-Pesa number in Kenya. See the rate, the fee and the shillings first.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
