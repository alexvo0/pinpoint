import type { Metadata } from "next";
import { Funnel_Display, Geist } from "next/font/google";
import "./globals.css";
import { Suspense } from "react";
import { AppSetup } from "@/components/app-setup";
import { Trail } from "@/components/back-button";
import { Visits } from "@/components/visits";
import { CategoryRows } from "@/components/category-rows";
import { getCategoryRows } from "@/lib/category-rows";
import { LOOK_SCRIPT } from "@/lib/look";
import { APP_NAME, SITE_URL, TAGLINE } from "@/lib/site";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const funnel = Funnel_Display({ variable: "--font-funnel", subsets: ["latin"], weight: ["600", "700"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: `${TAGLINE} Countries, World Heritage Sites, race tracks, stadiums and more.`,
  // Its name on the home screen of an iPhone, and no bars of the browser when it is opened from there.
  appleWebApp: { capable: true, title: APP_NAME, statusBarStyle: "default" },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geist.variable} ${funnel.variable} h-full`} suppressHydrationWarning>
      <head>
        {/* The look chosen in Settings, or dark on a phone, set before the first paint so the page never flashes. */}
        <script dangerouslySetInnerHTML={{ __html: LOOK_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col bg-bg text-ink"><CategoryRows rows={await getCategoryRows()}>{children}</CategoryRows><AppSetup /><Suspense><Trail />{process.env.VERCEL_ENV === "production" && <Visits />}</Suspense></body>
    </html>
  );
}
