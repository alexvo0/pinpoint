"use client";

import { Export } from "@phosphor-icons/react";
import { showToast } from "@/components/toast";

/** Opens the phone's own share menu; copies the link where there is none. */
export function ShareProfile({ path, title }: { path: string; title: string }) {
  const share = async () => {
    const url = new URL(path, window.location.origin).toString();
    if (navigator.share) {
      try { await navigator.share({ title, url }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(url); showToast({ title: "Link copied", line: "Anyone can open it, without an account" }); }
    catch { showToast({ title: "Copy this link", line: url }); }
  };
  return (
    <button type="button" onClick={share} aria-label="Share your profile"
      className="inline-flex size-11 items-center justify-center rounded-full border border-cl bg-card hover:bg-bg"><Export size={22} /></button>
  );
}
