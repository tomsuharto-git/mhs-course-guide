import type { Metadata } from "next";
import { Bebas_Neue, DM_Sans } from "next/font/google";
import "./globals.css";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { ChatWidget } from "@/components/chat/ChatWidget";
import { SiteAnalytics } from "@/components/layout/SiteAnalytics";

const bebasNeue = Bebas_Neue({
  variable: "--font-heading",
  subsets: ["latin"],
  weight: "400",
});

const dmSans = DM_Sans({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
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
        {/* Off until the Anthropic account has credit: set NEXT_PUBLIC_CHAT_ENABLED=true and redeploy. */}
        {process.env.NEXT_PUBLIC_CHAT_ENABLED === "true" && <ChatWidget />}
        <SiteAnalytics />
      </body>
    </html>
  );
}
