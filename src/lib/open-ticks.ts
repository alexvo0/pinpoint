"use client";

import { createContext, useContext, useSyncExternalStore } from "react";

// What somebody without an account ticks on a list of somebody else. It stays on this device until they save the list.
// Inside the browser of another app (Instagram) it stands in the address as well: that is all that comes along to Safari.

const NONE: string[] = [];
const kept = new Map<string, string[]>(), listeners = new Set<() => void>();
const keyOf = (list: string) => `open:${list}`;
const ID = /^\d{1,18}$/;
/** Ids in the address, short: "3k9.3ka". */
export const packTicks = (ids: string[]) => ids.map((id) => Number(id).toString(36)).join(".");
export const unpackTicks = (text: string | null) => (text ?? "").split(".").slice(0, 500).flatMap((x) => { const n = parseInt(x, 36); return /^[0-9a-z]{1,11}$/.test(x) && Number.isSafeInteger(n) ? [String(n)] : []; });

function read(list: string): string[] {
  const have = kept.get(list);
  if (have) return have;
  let ids: string[] = [];
  try {
    const v: unknown = JSON.parse(localStorage.getItem(keyOf(list)) ?? "[]");
    if (Array.isArray(v)) ids = v.filter((x): x is string => typeof x === "string" && ID.test(x));
  } catch { /* private mode, or something else wrote there */ }
  const all = [...new Set([...ids, ...unpackTicks(new URLSearchParams(location.search).get("t"))])];
  kept.set(list, all.length ? all : NONE);
  return kept.get(list)!;
}
function write(list: string, ids: string[]) {
  kept.set(list, ids);
  try { if (ids.length) localStorage.setItem(keyOf(list), JSON.stringify(ids)); else localStorage.removeItem(keyOf(list)); } catch { /* then it lasts as long as the page */ }
  listeners.forEach((f) => f());
}
export const readTicks = read;
export const clearTicks = (list: string) => write(list, NONE);
export const flipTick = (list: string, id: string) => { const now = read(list); write(list, now.includes(id) ? now.filter((x) => x !== id) : [...now, id]); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useOpenTicks = (list: string) => useSyncExternalStore(subscribe, () => read(list), () => NONE);

/** Which ticks are in a part of a list that is too long to know by heart, by part. What was ticked on its page is in it. */
const inside = new Map<string, ReadonlyMap<string, boolean>>(), NO_PART: ReadonlyMap<string, boolean> = new Map();
export function sayInPart(part: string, ids: string[], yes: Set<string>) {
  inside.set(part, new Map([...(inside.get(part) ?? NO_PART), ...ids.map((id) => [id, yes.has(id)] as const)]));
  listeners.forEach((f) => f());
}
export const useInPart = (part: string | null) => useSyncExternalStore(subscribe, () => (part && inside.get(part)) || NO_PART, () => NO_PART);

/** Around a list that somebody without an account looks at: its boxes tick here and not in the database. */
export const OpenTicks = createContext<{ on: string[]; flip: (id: string) => void } | null>(null);
export const useOpen = () => useContext(OpenTicks);

/** Instagram, TikTok and others open a link in a browser of their own, where Google refuses to sign anybody in. */
export const inApp = (agent: string) => /Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|TikTok|Snapchat|Pinterest|LinkedInApp|\bLine\/|; wv\)/i.test(agent)
  || (/iPhone|iPod|iPad/.test(agent) && /AppleWebKit/.test(agent) && !/Safari\//.test(agent));
