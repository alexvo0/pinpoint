"use client";

import { useSyncExternalStore } from "react";
import type { StartTitle } from "@/app/start-actions";
import type { StartList } from "@/lib/own-lists";

/** What somebody chose so far. Kept on this device until it is saved, so signing in halfway loses nothing. */
export type Draft = {
  themes: number[]; lists: string[];
  /** Only these types of a list ("Ferrari" of the cars), by list id. Nothing here: all of it. */ types: Record<string, string[]>;
  /** Ticked things, by id: the list they were ticked on. */ ticks: Record<string, string>;
  /** Ticked titles and artists that we only know by name, or that are on none of their lists: what stands on screen for them. */ titles: Record<string, StartTitle>;
  /** A list of their own, for what fits no theme. */ own: StartList | null;
  /** They pressed the last button and went to sign in: save when they come back. */ save: boolean;
};
const KEY = "start", EMPTY: Draft = { themes: [], lists: [], types: {}, ticks: {}, titles: {}, own: null, save: false };
let now: Draft | null = null;
const listeners = new Set<() => void>();

/** What was written down before, or stands in an address: only what has the right shape. */
function clean(d: Partial<Draft>): Draft {
  const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return {
    themes: Array.isArray(d.themes) ? d.themes.filter((x) => Number.isInteger(x)) : [], lists: texts(d.lists),
    types: d.types && typeof d.types === "object" ? Object.fromEntries(Object.entries(d.types).map(([k, v]) => [k, texts(v)])) : {},
    ticks: d.ticks && typeof d.ticks === "object" ? Object.fromEntries(Object.entries(d.ticks).filter(([, v]) => typeof v === "string")) : {}, save: d.save === true,
    titles: d.titles && typeof d.titles === "object" ? Object.fromEntries(Object.entries(d.titles).filter(([, t]) => typeof t?.name === "string" && typeof t.type === "string")) : {},
    own: d.own && typeof d.own.name === "string" && Array.isArray(d.own.items) ? { name: d.own.name, items: d.own.items.filter((x) => typeof x?.name === "string").map((x) => ({ name: x.name, on: x.on === true })) } : null,
  };
}
/**
 * All of it in an address (`?d=`): from the browser inside Instagram nothing else comes along to Safari, where Google does sign
 * people in. Never says that it has to be saved: somebody else can write such an address.
 */
export function packDraft(d: Draft): string {
  const ticks: Record<string, string> = {};
  for (const [id, list] of Object.entries(d.ticks)) ticks[list] = ticks[list] ? `${ticks[list]}.${id}` : id;
  const { themes, lists, types, own } = d, titles = Object.fromEntries(Object.entries(d.titles).filter(([id]) => d.ticks[id]));
  return btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ themes, lists, types, titles, own, ticks })))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unpackDraft(text: string): Draft | null {
  try {
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))) as Partial<Draft>;
    const ticks = Object.fromEntries(Object.entries(d.ticks ?? {}).flatMap(([list, ids]) => String(ids).split(".").filter((id) => /^[qa]?\d{1,18}$/.test(id)).map((id) => [id, list])));
    return clean({ ...d, ticks, save: false });
  } catch { return null; }
}

function read(): Draft {
  if (now) return now;
  now = EMPTY;
  try {
    const sent = new URLSearchParams(location.search).get("d"), came = sent ? unpackDraft(sent) : null;
    if (came) { now = came; localStorage.setItem(KEY, JSON.stringify(came)); return now; }
    const d = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Draft> | null;
    if (d) now = clean(d);
  } catch { /* private mode, or something else wrote there */ }
  return now;
}
export function change(part: Partial<Draft> | null) {
  now = part ? { ...read(), ...part } : EMPTY;
  try { if (part) localStorage.setItem(KEY, JSON.stringify(now)); else localStorage.removeItem(KEY); } catch { /* then it only lasts as long as the page */ }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useDraft = () => useSyncExternalStore(subscribe, read, () => EMPTY);
