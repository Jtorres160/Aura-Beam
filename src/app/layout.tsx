import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Instrument_Serif, Spline_Sans_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppSessionProvider } from "@/components/providers/session-provider";
import { CookieConsent } from "@/components/cookie-consent";
import "./globals.css";

const display = Instrument_Serif({
  variable:"--font-display",
  weight:"400",
  style:["normal","italic"],
  subsets:["latin"],
  display:"swap"
});

const instrumentSans = Instrument_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

const splineSansMono = Spline_Sans_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Aura — Trading Card Archive & Deck Builder",
    template: "%s | Aura",
  },
  description:
    "Scan and organize your trading cards, compare prices, and playtest Magic decks. Aura supports Magic: The Gathering, Pokémon, and Yu-Gi-Oh! cards.",
  keywords: [
    "trading cards",
    "card scanner",
    "Pokémon cards",
    "Magic The Gathering",
    "Yu-Gi-Oh",
    "card pricing",
    "card collection",
    "TCG",
  ],
  authors: [{ name: "Aura" }],
  openGraph: {
    title: "Aura — Trading Card Archive & Deck Builder",
    description: "Scan, identify, and value your trading cards instantly.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Extend the layout into the display's safe areas so env(safe-area-inset-*)
  // resolves to real values on notched / home-indicator devices (iOS + Android).
  // Without this, those insets report 0 and the bottom nav sits under the
  // gesture bar. maximumScale intentionally omitted — pinch-to-zoom restored
  // for WCAG 1.4.4.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafaf7" },
    { media: "(prefers-color-scheme: dark)", color: "#091618" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${instrumentSans.variable} ${display.variable} ${splineSansMono.variable} h-full antialiased`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col font-sans">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          <AppSessionProvider>
            <TooltipProvider>
              {children}
              <CookieConsent />
            </TooltipProvider>
          </AppSessionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
