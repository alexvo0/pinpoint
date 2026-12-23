import { Suspense } from "react";
import type { Metadata } from "next";
import { ProfileSettings } from "@/components/profile/profile-settings";
import { ThemeChoice } from "@/components/theme-choice";
import { getUser } from "@/lib/data";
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

/** Settings: the look of the app, and where the data and pictures come from. Photos credit their maker when opened large. */
export default function SettingsPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 desk:px-6">
      <h1 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.03em]">Settings</h1>

      <section className="mt-6" aria-labelledby="look">
        <h2 id="look" className="mb-2 text-sm font-medium text-mut">Look</h2>
        <ThemeChoice />
        <p className="mt-2 text-sm text-mut">Kept on this device.</p>
      </section>

      <Suspense>
        <ProfileSettings />
      </Suspense>

      <section className="mt-8" aria-labelledby="credits">
        <h2 id="credits" className="mb-2 text-sm font-medium text-mut">Where things come from</h2>
        <ul className="overflow-hidden rounded-card border border-cl bg-card">
          {CREDITS.map((c) => (
            <li key={c.what} className="border-b border-line px-4 py-3 last:border-b-0">
              <span className="block font-medium">{c.what}</span>
              <span className="block text-sm text-mut">
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="underline">{c.who}</a>, {c.licence}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-mut">Photos of things show their maker and licence when you open them large. {APP_NAME} is not linked to any brand on its lists.</p>
      </section>

      <Suspense><SignOut /></Suspense>
    </main>
  );
}

/** Only for people who are signed in. */
async function SignOut() {
  if (!(await getUser())) return null;
  return (
    <form action="/auth/signout" method="post" className="mt-8">
      <button className="min-h-11 text-sm font-medium text-mut">Sign out</button>
    </form>
  );
}
