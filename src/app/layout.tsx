import type { Metadata, Viewport } from "next";
import { Funnel_Display, Geist } from "next/font/google";
import "./globals.css";
import { CategoryRows } from "@/components/category-rows";
import { getCategoryRows } from "@/lib/category-rows";
import { APP_NAME, SITE_URL, TAGLINE } from "@/lib/site";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });
const funnel = Funnel_Display({ variable: "--font-funnel", subsets: ["latin"], weight: ["600"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: `${TAGLINE} Countries, World Heritage Sites, race tracks, stadiums and more.`,
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F4F4F6" },
    { media: "(prefers-color-scheme: dark)", color: "#120E26" },
  ],
};

const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.classList.add(t)}catch(e){}`;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geist.variable} ${funnel.variable} h-full`} suppressHydrationWarning>
      <head>
        {/* The look chosen in Settings, set before the first paint so the page never flashes. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col bg-bg text-ink"><CategoryRows rows={await getCategoryRows()}>{children}</CategoryRows></body>
    </html>
  );
}
