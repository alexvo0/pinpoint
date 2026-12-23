import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { CaretRight, Info, Moon, NotePencil, SignOut as SignOutIcon, Star } from "@phosphor-icons/react/dist/ssr";
import { ROW } from "@/components/settings-row-style";
import { Row, Rows } from "@/components/settings-rows";
import { ProfileSettings } from "@/components/profile/profile-settings";
import { InstallRow } from "@/components/install-row";
import { DeleteAccount, DownloadLogs } from "@/components/profile/your-data";
import { RatingChoice } from "@/components/rating";
import { getRatingOutOf, getUser } from "@/lib/data";
import { ThemeChoice } from "@/components/theme-choice";
import { getMyProfile } from "@/lib/profile";
import { APP_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Settings" };

const CREDITS: { what: string; who: string; url: string; licence: string }[] = [
  { what: "Country shapes", who: "Natural Earth", url: "https://www.naturalearthdata.com/", licence: "Public domain" },
  { what: "Map tiles: water, streets and names", who: "OpenFreeMap, with data from OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright", licence: "ODbL" },
  { what: "Round flags", who: "circle-flags by HatScripts", url: "https://github.com/HatScripts/circle-flags", licence: "MIT" },
  { what: "Places, dates and names", who: "Wikidata", url: "https://www.wikidata.org/", licence: "CC0" },
  { what: "World Heritage Sites", who: "UNESCO World Heritage Centre", url: "https://whc.unesco.org/en/list/", licence: "Facts from the public list" },
  { what: "F1 circuits", who: "F1DB", url: "https://github.com/f1db/f1db", licence: "CC BY 4.0" },
  { what: "McDonald's branches", who: "Overture Maps Foundation", url: "https://overturemaps.org/", licence: "CDLA-Permissive-2.0" },
];

/** Settings: rows in groups. Photos credit their maker when opened large. */
export default function SettingsPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 desk:px-6">
      <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Settings</h1>

      <Suspense>
        <ProfileSettings />
      </Suspense>

      <Rows title="The app">
        <div className={ROW}>
          <Moon size={22} weight="duotone" className="shrink-0 text-mut" aria-hidden />
          <span className="font-medium">Look</span>
          <span className="ml-auto w-[210px]"><ThemeChoice /></span>
        </div>
        <Suspense><Ratings /></Suspense>
        <InstallRow appName={APP_NAME} />
        <Row icon={<Info size={22} weight="duotone" />} label="Where things come from">
          <ul className="overflow-hidden rounded-card border border-cl bg-card">
            {CREDITS.map((c) => (
              <li key={c.what} className="border-b border-line px-4 py-2.5 last:border-b-0">
                <span className="block font-medium">{c.what}</span>
                <span className="block text-sm text-mut">
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="underline">{c.who}</a>, {c.licence}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 px-1 text-sm text-mut">Photos of things show their maker and licence when you open them large. {APP_NAME} is not linked to any brand on its lists.</p>
        </Row>
      </Rows>

      <Suspense><Account /></Suspense>
    </main>
  );
}

/** Stars or out of 10. Only people with an account rate anything. */
async function Ratings() {
  if (!(await getUser())) return null;
  return (
    <div className={ROW}>
      <Star size={22} weight="duotone" className="shrink-0 text-mut" aria-hidden />
      <span className="font-medium">Ratings</span>
      <span className="ml-auto w-[210px]"><RatingChoice outOf={await getRatingOutOf()} /></span>
    </div>
  );
}

/** Only for people who are signed in. */
async function Account() {
  const me = await getMyProfile();
  if (!me) return null;
  return (
    <Rows title="Your account">
      <Link href="/suggestions" className={ROW}><NotePencil size={22} weight="duotone" className="text-mut" aria-hidden /><span className="flex-1 font-medium">Your suggestions</span><CaretRight size={16} className="text-mut" aria-hidden /></Link>
      <DownloadLogs />
      <form action="/auth/signout" method="post">
        <button className={`${ROW} font-medium`}><SignOutIcon size={22} weight="duotone" className="text-mut" aria-hidden />Sign out</button>
      </form>
      <DeleteAccount username={me.username} />
    </Rows>
  );
}
