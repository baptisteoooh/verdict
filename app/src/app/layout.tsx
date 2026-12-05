import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Geist, Newsreader } from "next/font/google";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Header } from "@/components/Header";
import { VERDICT_PROGRAM_ID, explorerAccount } from "@/lib/constants";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans-src", display: "swap" });
const serif = Newsreader({ subsets: ["latin"], style: "italic", weight: "400", variable: "--font-serif-src", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Verdict · prediction markets that settle honestly", template: "%s · Verdict" },
  description:
    "Verdict settles PREDICT pm-AMM prediction markets on Solana: bonded proposals, open challenges, and a jury of World ID–verified humans.",
};

export const viewport: Viewport = {
  themeColor: "#f1ede2",
  colorScheme: "light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`}>
      <body>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <Providers>
          <Header />
          <main id="main" className="site-main">
            {children}
          </main>
          <footer className="site-footer">
            <div className="wrap footer-row">
              <span>Solana devnet. Test tokens only. Markets trade on the PREDICT pm-AMM; Verdict is their resolution authority.</span>
              <span>
                <Link href="/how-it-works">How it works</Link>
                {" · "}
                <a href={explorerAccount(VERDICT_PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer">
                  Program on explorer
                </a>
                {" · "}
                <a href="https://github.com/baptisteoooh/verdict" target="_blank" rel="noreferrer">
                  Source
                </a>
              </span>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
