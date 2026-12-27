"use client";

import type { Setup } from "@/components/make/set-up";
import type { Pick } from "@/lib/own-lists";

/** A list in the making, kept on this device until it is made or started over (Alex, 26 Dec 2026). Gone when somebody signs out. */
export type Draft = { /** The address it was started from: a version of another list is a draft of its own. */ at: string; name: string; picks: Pick[]; said: string | null; ranked: boolean | null; setup: Partial<Setup> };
const KEY = "list-draft";
export function getDraft(): Draft | null {
  try { const d = JSON.parse(localStorage.getItem(KEY) ?? "null") as Draft | null; return Array.isArray(d?.picks) ? d : null; } catch { return null; }
}
export function keepDraft(d: Draft | null) {
  try { if (d) localStorage.setItem(KEY, JSON.stringify(d)); else localStorage.removeItem(KEY); } catch { /* then it only lasts as long as the page */ }
}
