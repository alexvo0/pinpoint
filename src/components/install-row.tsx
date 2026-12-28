"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { CaretRight, DeviceMobile, DotsThree, DotsThreeVertical, Export, PlusSquare } from "@phosphor-icons/react";
import { Sheet } from "@/components/profile/sheet";
import { ROW } from "@/components/settings-row-style";
import { device, isInstalled, takeAsk, type Device } from "@/lib/install";

const never = () => () => {};
type Step = { icon: ReactNode; text: ReactNode };
const STEPS: Record<Device, Step[]> = {
  iphone: [
    { icon: <DotsThree size={24} weight="bold" />, text: <>Open this page in Safari and tap the three dots next to the address, then <b>Share</b>. On an older iPhone, Share is in the bar itself.</> },
    { icon: <Export size={22} />, text: <>Scroll down and tap <b>Add to Home Screen</b>.</> },
    { icon: <PlusSquare size={22} />, text: <>Tap <b>Add</b>. Sign in once more in the app, because it doesn&apos;t share that with Safari.</> },
  ],
  android: [
    { icon: <DotsThreeVertical size={24} weight="bold" />, text: <>Tap the three dots at the top of the browser.</> },
    { icon: <PlusSquare size={22} />, text: <>Tap <b>Add to home screen</b>, then <b>Install</b>.</> },
  ],
  other: [],
};

/** How to put the app on a home screen. Only on a phone or tablet, and gone once it is opened from there. `guess`: what the server made of the browser, so the row is there from the start. */
export function InstallRow({ appName, guess }: { appName: string; guess: Device }) {
  const on = useSyncExternalStore<Device>(never, () => (isInstalled() ? "other" : device()), () => guess);
  const [open, setOpen] = useState(false);
  if (on === "other") return null;
  const tap = async () => {
    const ask = takeAsk();
    if (!ask) { setOpen(true); return; }
    // Android asks by itself. If that doesn't work, the steps do.
    try { await ask.prompt(); } catch { setOpen(true); }
  };
  return (
    <div className="[@media(display-mode:standalone)]:hidden">
      <button type="button" aria-haspopup="dialog" onClick={tap} className={ROW}>
        <DeviceMobile size={22} weight="duotone" className="shrink-0 text-mut" aria-hidden />
        <span className="flex-1 font-medium">Put it on your home screen</span>
        <CaretRight size={16} className="shrink-0 text-mut" aria-hidden />
      </button>
      {open && (
        <Sheet title="On your home screen" sub={`${appName} then opens like any other app, on the whole screen.`} onClose={() => setOpen(false)}>
          <ol className="overflow-hidden rounded-card border border-edge bg-card">
            {STEPS[on].map((s, i) => (
              <li key={i} className="flex items-center gap-3.5 border-b border-line px-4 py-3 last:border-b-0">
                <span aria-hidden className="inline-flex size-10 shrink-0 items-center justify-center rounded-tile bg-tint text-tk">{s.icon}</span>
                <span className="leading-snug">{s.text}</span>
              </li>
            ))}
          </ol>
        </Sheet>
      )}
    </div>
  );
}
