import type { Metadata, Viewport } from "next";
import { Fredoka, Nunito } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import "./globals.css";
import { BRAND } from "@/lib/config";
import UtmCapture from "@/components/UtmCapture";
import SiteAnalytics from "@/components/SiteAnalytics";

const display = Fredoka({ variable: "--font-display-face", subsets: ["latin"], weight: ["600", "700"] });
const body = Nunito({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.siteUrl),
  title: `${BRAND.name} · A funny custom song, made for them`,
  description:
    "Tell us a few funny things about someone you love. We write and produce a custom song about them in minutes. $29. Written and sung by AI.",
  openGraph: {
    title: `${BRAND.name} · A funny custom song, made for them`,
    description: "A custom, funny song about someone you love. Ready in minutes. $29.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#fff8ef",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <UtmCapture />
        <SiteAnalytics />
        <header className="w-full">
          <div className="mx-auto max-w-3xl px-4 py-4 flex items-center justify-between">
            <Link href="/" aria-label={`${BRAND.name} home`} className="block">
              <Image
                src="/brand/wordmark.svg"
                alt={BRAND.name}
                width={211}
                height={32}
                priority
                unoptimized
                className="h-7 w-auto sm:h-8"
              />
            </Link>
            <Link href="/create" className="text-sm font-semibold text-pink-dark underline underline-offset-4">
              Make a song
            </Link>
          </div>
        </header>
        <main className="flex-1 w-full">{children}</main>
        <footer className="w-full border-t border-line mt-16">
          <div className="mx-auto max-w-3xl px-4 py-8 text-sm text-muted space-y-3">
            <p>Songs are written and sung by AI. Every song is made new for your order.</p>
            <nav className="flex flex-wrap gap-x-5 gap-y-2">
              <Link href="/terms" className="underline underline-offset-4">Terms</Link>
              <Link href="/privacy" className="underline underline-offset-4">Privacy</Link>
              <Link href="/refunds" className="underline underline-offset-4">Refund policy</Link>
              <Link href="/ai" className="underline underline-offset-4">About our AI</Link>
              <a href={`mailto:${BRAND.supportEmail}`} className="underline underline-offset-4">Contact</a>
              <a href="https://instagram.com/nobodysingsthis" className="underline underline-offset-4" rel="noopener">
                Instagram
              </a>
            </nav>
            <p>© 2026 {BRAND.name}</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
