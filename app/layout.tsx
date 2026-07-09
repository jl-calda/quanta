import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { readPreferences } from "@/lib/preferences/server";
import { PreferencesProvider } from "@/lib/preferences/provider";
import { ConditionalAppBar } from "@/components/conditional-app-bar";
import { ConfirmProvider } from "@/components/shared/confirm-provider";

// Rendered math notation uses Fira Math (self-hosted @font-face in
// tokens/typography.css, Geist fallback) — the STIX google import is retired.

export const metadata: Metadata = {
  title: "Quanta",
  description:
    "Live-math engineering calculations — type formulas that render as textbook notation, track units, and recalculate like a spreadsheet.",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const { density, theme, keymap } = await readPreferences();

  return (
    <html
      lang="en"
      data-density={density}
      data-theme={theme}
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      suppressHydrationWarning
    >
      <body>
        <PreferencesProvider initialDensity={density} initialTheme={theme} initialKeymap={keymap}>
          <ConfirmProvider>
            <div className="flex min-h-screen flex-col">
              <ConditionalAppBar />
              {children}
            </div>
          </ConfirmProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}
