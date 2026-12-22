import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { ChatWidget } from "@/components/chat/ChatWidget";
import { TermsGateLoader } from "@/components/account/TermsGateLoader";
import { SiteAnalytics } from "@/components/layout/SiteAnalytics";

// Kept in the repo (SIL Open Font License), not fetched from Google at build time: Vercel
// builds failed on 2026-12-21 when that fetch did.
const bebasNeue = localFont({
  src: "./fonts/bebas-neue-latin.woff2",
  variable: "--font-heading",
  weight: "400",
});

const dmSans = localFont({
  src: "./fonts/dm-sans-latin.woff2",
  variable: "--font-body",
  weight: "400 700",
});

export const metadata: Metadata = {
  title: "MHS Course Guide 2026-2027",
  description:
    "Searchable course catalog and track flowcharts for Montclair High School's 2026-2027 Program of Studies.",
  icons: {
    icon: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${bebasNeue.variable} ${dmSans.variable} antialiased`}
      >
        <Header />
        <main className="min-h-[calc(100vh-160px)]">{children}</main>
        <Footer />
        {/* On in Production only. If the prepaid Anthropic credit runs out, unset NEXT_PUBLIC_CHAT_ENABLED and redeploy. */}
        {process.env.NEXT_PUBLIC_CHAT_ENABLED === "true" && <ChatWidget />}
        <TermsGateLoader />
        <SiteAnalytics />
      </body>
    </html>
  );
}
