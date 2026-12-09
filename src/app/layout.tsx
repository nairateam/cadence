import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible, Geist, Literata, Newsreader } from "next/font/google";
import { ConverterProvider } from "@/components/ConverterProvider";
import { PlayerProvider } from "@/components/PlayerProvider";
import { AppShell } from "@/components/AppShell";
import { Suspense } from "react";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const literata = Literata({ variable: "--font-literata", subsets: ["latin"], style: ["normal", "italic"] });
const newsreader = Newsreader({ variable: "--font-newsreader", subsets: ["latin"], style: ["normal", "italic"] });
const atkinson = Atkinson_Hyperlegible({ variable: "--font-atkinson", subsets: ["latin"], weight: ["400", "700"] });

export const metadata: Metadata = {
  title: "Cadence — PDFs you can read or hear",
  description: "Turn any PDF into a natural-sounding audiobook, and read along as it plays.",
  appleWebApp: { capable: true, title: "Cadence", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#F4F0E8",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${literata.variable} ${newsreader.variable} ${atkinson.variable}`}>
      <body className="antialiased">
        <AppShell />
        <ConverterProvider>
          <PlayerProvider>
            <div className="relative mx-auto min-h-dvh w-full max-w-[440px] bg-paper shadow-[0_0_60px_rgb(27_25_22/0.08)]">
              <Suspense>{children}</Suspense>
            </div>
          </PlayerProvider>
        </ConverterProvider>
      </body>
    </html>
  );
}
