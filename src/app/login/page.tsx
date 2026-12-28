import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "@phosphor-icons/react/dist/ssr";
import { CategoryIcon } from "@/components/icon";
import { hueVars, type Hue, type IconName } from "@/lib/categories";
import { APP_NAME } from "@/lib/site";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

/** A taste of what people keep track of, in short words that fit three beside each other. */
const EXAMPLES: [string, IconName, Hue][] = [
  ["Countries", "Globe", "travel"], ["Restaurants", "ForkKnife", "food"], ["Cars", "Car", "cars"],
  ["Race tracks", "FlagCheckered", "motor"], ["Stadiums", "SoccerBall", "football"], ["Parks", "Tree", "nature"],
  ["Climbs", "Mountains", "cycling"], ["Films", "FilmSlate", "film"],
];
const ROUND = "inline-flex size-[58px] items-center justify-center rounded-full";

export default function LoginPage() {
  return (
    <main className="hue-top flex min-h-dvh flex-col px-5 pb-6 pt-8 desk:justify-center">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col text-center desk:flex-none">
        <p className="font-display text-lg font-semibold tracking-[-0.03em]">{APP_NAME}</p>
        <h1 className="mt-5 text-balance font-display text-[33px] font-semibold leading-[1.06] tracking-[-0.03em]">Keep track of anything</h1>
        <p className="mt-2.5 text-balance text-mut">Follow any list or make your own. Log something once and it counts on every list it’s on.</p>
        <ul className="my-auto grid grid-cols-3 gap-x-2 gap-y-5 py-7 text-sm font-medium">
          {EXAMPLES.map(([name, icon, hue]) => (
            <li key={name} className="grid justify-items-center gap-2">
              <span className={ROUND} style={{ background: hueVars(hue).tint, color: hueVars(hue).deep }}><CategoryIcon name={icon} size={28} /></span>
              {name}
            </li>
          ))}
          <li className="grid justify-items-center gap-2">
            <span className={`${ROUND} border border-dashed border-ring text-mut`}><Plus size={24} weight="bold" aria-hidden /></span>
            Your own list
          </li>
        </ul>
        <Suspense>
          <LoginForm />
        </Suspense>
        <Link href="/explore" className="mt-1.5 inline-flex min-h-11 items-center self-center px-4 text-[15px] text-mut">Look around first</Link>
        <p className="text-balance text-xs text-mut">Your friends see what you log. You can keep any log, or your progress on a list, private.</p>
      </div>
    </main>
  );
}
