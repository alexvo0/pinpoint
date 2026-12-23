"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { NavigationArrow } from "@phosphor-icons/react";
import { locate } from "@/app/near-actions";
import { showToast } from "@/components/toast";

/**
 * Finds the city you are in. Somebody who allowed it before isn't asked again: then it looks by itself, unless the page
 * already goes by the phone's location (`known`). Only a rounded spot goes out, and only the city is remembered.
 */
function useLocate(known: boolean) {
  const [busy, setBusy] = useState(false);
  const tried = useRef(false);
  const find = useCallback((quiet: boolean) => {
    const say = (title: string, line: string) => { if (!quiet) showToast({ title, line }); };
    if (!("geolocation" in navigator)) return say("No location here", "This browser can't tell where you are");
    setBusy(true);
    const round = (v: number) => Math.round(v * 100) / 100;
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      const r = await locate(round(coords.latitude), round(coords.longitude)).catch(() => ({ ok: false, city: null }));
      setBusy(false);
      if (!r.ok) say("That didn't work", "Please try again");
      else if (!r.city) say("No city close by", "We have no lists around here yet");
    }, (e) => {
      setBusy(false);
      say("No location", e.code === e.PERMISSION_DENIED ? "Allow it for this site in your browser's settings" : "Please try again");
    }, { maximumAge: 600_000, timeout: 10_000 });
  }, []);
  useEffect(() => {
    if (known || tried.current) return;
    tried.current = true;
    navigator.permissions?.query({ name: "geolocation" }).then((p) => { if (p.state === "granted") find(true); }).catch(() => {});
  }, [known, find]);
  return { busy, find };
}

/** Looks by itself for somebody who allowed it before, and never asks. */
export function LocateQuietly({ known }: { known: boolean }) {
  useLocate(known);
  return null;
}

export function LocateButton({ known, children, className }: { known: boolean; children: React.ReactNode; className?: string }) {
  const { busy, find } = useLocate(known);
  return (
    <button type="button" disabled={busy} onClick={() => find(false)} className={className ?? "inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-acc disabled:opacity-60"}>
      <NavigationArrow size={16} weight="bold" aria-hidden />{busy ? "Looking" : children}
    </button>
  );
}
