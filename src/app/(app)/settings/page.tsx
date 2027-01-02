import { Suspense, type ReactNode } from "react";
import { headers } from "next/headers";
import Link from "next/link";
import type { Metadata } from "next";
import { CaretRight, FileText, Info, Moon, NotePencil, ShieldCheck, SignOut as SignOutIcon, Star } from "@phosphor-icons/react/dist/ssr";
import { PageTop } from "@/components/page-top";
import { ROW } from "@/components/settings-row-style";
import { Row, Rows } from "@/components/settings-rows";
import { ProfileSettings } from "@/components/profile/profile-settings";
import { InstallRow } from "@/components/install-row";
import { DeleteAccount, DownloadLogs } from "@/components/profile/your-data";
import { RatingChoice } from "@/components/rating";
import { getMyProfile } from "@/lib/data";
import { deviceOf } from "@/lib/install";
import { ThemeChoice } from "@/components/theme-choice";

import { APP_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Settings" };

const CREDITS: { what: string; who: string; url: string; licence: string }[] = [
  { what: "Country shapes", who: "Natural Earth", url: "https://www.naturalearthdata.com/", licence: "Public domain" },
  { what: "Map tiles: water, streets and names", who: "OpenFreeMap, with data from OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright", licence: "ODbL" },
  { what: "Round flags", who: "circle-flags by HatScripts", url: "https://github.com/HatScripts/circle-flags", licence: "MIT" },
  { what: "Places, dates and names", who: "Wikidata", url: "https://www.wikidata.org/", licence: "CC0" },
  { what: "World Heritage Sites", who: "UNESCO World Heritage Centre", url: "https://whc.unesco.org/en/list/", licence: "Facts from the public list" },
  { what: "F1 circuits", who: "F1DB", url: "https://github.com/f1db/f1db", licence: "CC BY 4.0" },
  { what: "McDonald's branches, and places to add to your own lists", who: "Overture Maps Foundation, with data from Foursquare, Meta, Microsoft and others", url: "https://docs.overturemaps.org/attribution/", licence: "CDLA-Permissive-2.0, Apache-2.0, CC0" },
];

/** Settings: rows in groups, all at once. Photos credit their maker when opened large. */
export default function SettingsPage() {
  return (
    <main className="on-sheet mx-auto max-w-2xl px-4 pt-5 desk:px-6">
      <Suspense fallback={<><Top back="/me" /><Waiting /></>}><Everything /></Suspense>
    </main>
  );
}

/** Back to your profile, or to Home without an account. */
const Top = ({ back }: { back: string }) => <PageTop inMenu title="Settings" back={back} label={back === "/" ? "Back to Home" : "Back to your profile"} />;

/** Three groups of about the height they get, so nothing jumps. */
function Waiting() {
  return (
    <div role="status" aria-label="Loading">
      {["h-[176px]", "h-[234px]", "h-[234px]"].map((h, i) => <div key={i} className={`mt-12 animate-pulse rounded-card bg-card/60 ${h}`} />)}
    </div>
  );
}

async function Everything() {
  const [me, agent] = await Promise.all([getMyProfile(), headers().then((h) => h.get("user-agent") ?? "")]);
  return (
    <>
      <Top back={me ? `/u/${me.username}` : "/"} />
      {me && <ProfileSettings me={me} />}
      <TheApp ratings={me && (
        <div className={ROW}>
          <Star size={22} weight="duotone" className="shrink-0 text-mut" aria-hidden />
          <span className="font-medium">Ratings</span>
          <span className="ml-auto w-[210px]"><RatingChoice outOf={me.rating_out_of === 10 ? 10 : 5} /></span>
        </div>
      )} install={<InstallRow guess={deviceOf(agent)} />} />
      {me && <Account username={me.username} />}
    </>
  );
}

function TheApp({ ratings, install }: { ratings: ReactNode; install: ReactNode }) {
  return (
    <Rows title="The app">
      <div className={ROW}>
        <Moon size={22} weight="duotone" className="shrink-0 text-mut" aria-hidden />
        <span className="font-medium">Look</span>
        <span className="ml-auto w-[210px]"><ThemeChoice /></span>
      </div>
      {ratings}
      {install}
      <Row icon={<Info size={22} weight="duotone" />} label="Where things come from">
        <ul className="card">
          {CREDITS.map((c) => (
            <li key={c.what} className="border-b border-line px-4 py-2.5 last:border-b-0">
              <span className="block font-medium">{c.what}</span>
              <span className="block text-sm text-mut">
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="underline">{c.who}</a>, {c.licence}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-mut">Photos of things show their maker and licence when you open them large. {APP_NAME} is not linked to any brand on its lists.</p>
      </Row>
      <Link href="/privacy" className={ROW}><ShieldCheck size={22} weight="duotone" className="text-mut" aria-hidden /><span className="flex-1 font-medium">Privacy</span><CaretRight size={16} className="text-mut" aria-hidden /></Link>
      <Link href="/terms" className={ROW}><FileText size={22} weight="duotone" className="text-mut" aria-hidden /><span className="flex-1 font-medium">Terms</span><CaretRight size={16} className="text-mut" aria-hidden /></Link>
    </Rows>
  );
}

/** Only for people who are signed in. */
function Account({ username }: { username: string }) {
  return (
    <Rows title="Your account">
      <Link href="/suggestions" className={ROW}><NotePencil size={22} weight="duotone" className="text-mut" aria-hidden /><span className="flex-1 font-medium">Your suggestions</span><CaretRight size={16} className="text-mut" aria-hidden /></Link>
      <DownloadLogs />
      <form action="/auth/signout" method="post">
        <button className={`${ROW} font-medium`}><SignOutIcon size={22} weight="duotone" className="text-mut" aria-hidden />Sign out</button>
      </form>
      <DeleteAccount username={username} />
    </Rows>
  );
}
