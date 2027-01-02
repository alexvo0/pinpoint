"use client";

import { useState, type ReactNode } from "react";
import { AboutYou } from "@/components/profile/settings-forms";
import { PlaceForm } from "@/components/profile/place-form";
import { Sheet } from "@/components/profile/sheet";
import type { MyPlace } from "@/lib/nearby";

/** Your name and line on your own profile: a tap changes them, there and then (Alex, 28 Dec 2026). */
export function AboutTap({ me, place, children }: { me: { name: string; username: string; bio: string }; place: MyPlace | null; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={`${me.name}. Change your name and line`} title="Change your name and line" onClick={() => setOpen(true)} className="block w-full rounded-tile text-center desk:text-left">{children}</button>
      {open && (
        <Sheet title="About you" onClose={() => setOpen(false)}>
          <AboutYou {...me} onSaved={() => setOpen(false)} />
          <h3 className="mb-2 mt-5 px-1 text-sm font-medium text-mut">Where you live</h3>
          <PlaceForm place={place} />
        </Sheet>
      )}
    </>
  );
}
