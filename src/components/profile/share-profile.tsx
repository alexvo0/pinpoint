"use client";

import { Export } from "@phosphor-icons/react";
import { sharePath } from "@/lib/share";

export function ShareProfile({ path, title }: { path: string; title: string }) {
  return (
    <button type="button" onClick={() => sharePath(path, title)} aria-label="Share your profile"
      className="inline-flex size-11 items-center justify-center rounded-full border border-cl bg-card hover:bg-bg"><Export size={22} /></button>
  );
}
