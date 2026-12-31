import type { Metadata } from "next";
import "./globals.css";
import "@/app/css/globals.css";
import Providers from "./providers";
import IosZoomFix from "@/components/IosZoomFix";
import type { Viewport } from "next";
import TawkToWidget from "@/components/TawkToWidget";
import GoogleTagManager from "@/components/GoogleTagManager";

export const metadata: Metadata = {
  metadataBase: new URL("https://hiilbox.com"),
  applicationName: "Hiilbox",
  title: {
    default: "Hiilbox | Trusted Crowdfunding & Fundraising",
    template: "%s | Hiilbox",
  },
  icons: {
    icon: [
      {
        // Note: Next.js appends cache-busting query strings to app/icon.svg automatically,
        // so referencing "/icon.svg" avoids hardcoding a build-specific hash.
        url: "/icon.svg",
        type: "image/svg+xml",
      },
    ],
    shortcut: ["/icon.svg"],
    apple: [
      {
        url: "https://cdn.hiilbox.com/2026/05/Hiilbox-logo-1.webp",
      },
    ],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col font-sans" suppressHydrationWarning>
        <GoogleTagManager />
        <IosZoomFix />
        <Providers>{children}</Providers>
        <TawkToWidget />
      </body>
    </html>
  );
}