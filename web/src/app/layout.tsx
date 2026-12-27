import Link from "next/link";
import type { Metadata, Viewport } from "next";
import "@fontsource/unifrakturmaguntia";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/newsreader/wght-italic.css";
import "./globals.css";
import { currentUser, demoMode } from "@/lib/auth";
import { maintenance } from "@/lib/services/settings";
import { TopBar } from "@/components/TopBar";
import { Toaster } from "@/components/Toaster";
import { densityScript } from "@/components/Density";
import { ServiceWorker } from "@/components/ServiceWorker";

export const metadata: Metadata = {
  icons: { icon: "/gazette.png", apple: "/icon-180.png" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Ghazette", statusBarStyle: "black-translucent" },
  title: { default: "Ghazette — read the bills, shape the law", template: "%s · Ghazette" },
  description: "Read bills published in the Gazette, propose changes clause by clause, and see what Parliament did with your input.",
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1,
  themeColor: "#0b3d2c",
  // Kept out from under a phone's rounded corners and home indicator when run from the home screen.
  viewportFit: "cover",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  const demo = demoMode();
  const maint = await maintenance();
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body className={demo ? "demo" : undefined} suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: densityScript }} />
        <ServiceWorker />
        <Toaster>
          {maint.on && <div className="maint-banner" role="status">{maint.message}</div>}
          <TopBar user={user} demo={demo} />
          <main id="app">{children}</main>
          <div className="footer-note"><Link href="/transparency">Moderation transparency report</Link> · <Link href="/record">Official record</Link> · <Link href="/rulings">Rulings</Link> · <Link href="/rules">Moderation rules</Link> · <Link href="/sittings">Order Paper</Link> · <Link href="/law">Law library</Link> · <Link href="/privacy">Privacy notice</Link>{demo && " · Demo · sample data · not an official service"}</div>
        </Toaster>
      </body>
    </html>
  );
}
