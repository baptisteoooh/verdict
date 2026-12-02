import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Libre_Caslon_Display } from "next/font/google";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";
import { Providers } from "@/components/Providers";
import { Header } from "@/components/Header";

const display = Libre_Caslon_Display({ weight: "400", subsets: ["latin"], variable: "--font-display" });
const sans = IBM_Plex_Sans({ weight: ["400", "500", "600"], subsets: ["latin"], variable: "--font-sans" });
const mono = IBM_Plex_Mono({ weight: ["400", "500"], subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Verdict — prediction markets you can trust",
  description:
    "Prediction markets on Solana whose disputes are settled by World ID–verified humans with no stake in the outcome.",
};

export const viewport: Viewport = {
  themeColor: "#101828",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <Providers>
          <Header />
          <main className="site-main">{children}</main>
          <footer className="site-footer">
            <div className="wrap">
              Devnet demo. Markets trade on the PREDICT pm-AMM; Verdict is their resolution authority. Test tokens only.
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
