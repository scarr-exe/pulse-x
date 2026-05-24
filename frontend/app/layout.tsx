import type { Metadata } from "next";
import "./globals.css";
import { WalletProvider } from "../lib/wallet-context";

export const metadata: Metadata = {
  title: "SSP — Sports Strategy Protocol",
  description: "Autonomous prediction market vault on XLayer",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
