"use client";

import { useSyncExternalStore } from "react";
import { unstable_rethrow } from "next/navigation";
import { forgetPages } from "@/lib/last-page";
import { tickTook } from "@/lib/pace";
import type { LogInput } from "@/lib/log-input";
import type { Way } from "@/lib/ways";
import type { SendAnswer } from "@/app/send/route";

/**
 * Logs on their way. A new log is written down on this device first and goes away only once the server says it has it, so
 * closing the app halfway or having no connection loses nothing. Each has a key of its own: sending it twice saves it once
 * (`my_send_log()`). Every log is an entry of its own in localStorage, so two open tabs never write over each other, and
 * public/offline.html writes the same ones.
 */
export type Waiting = {
  key: string; /** Whose: another account on this device never sees or sends it. */ user: string;
  entity: string; name: string; /** When it was tapped. */ at: number;
  /** Null for a bare tick. */ log: Omit<LogInput, "entityId"> | null; /** A tick that is no log: spotted, or driven on a track. */ way?: Way;
  /** It may have arrived, though nobody heard. */ tried: boolean;
  /** Removed here after it was tried: the server still has to hear that. */ back?: boolean;
  /** The server can't save it, and why. It stays until the person decides. */ refused?: string;
};
/** Something without a connection that wasn't among the kept lists: only its name, until the person picks the thing it is. */
export type Noted = Pick<Waiting, "key" | "user" | "name" | "at"> & { log: Omit<LogInput, "entityId"> | null };
const PRE = "waiting:", NOTE = "noted:", ME = "me";

let me: string | null = null, cache: Waiting[] | null = null;
/** Being sent from this page right now, since when. */
const busy = new Map<string, number>();
/** Ticks on their way to the server: they show as ticked from the first moment (`tickNow()`), and what needs them there first can wait. */
const onWay = new Map<string, { entity: string; sent: Promise<unknown> }>();
/** Sending these from this page went wrong once, so they show as waiting at once. */
const failed = new Set<string>();
const listeners = new Set<() => void>();
const PATIENCE = 6000, GIVE_UP = 25_000;

const isWaiting = (w: unknown): w is Waiting => {
  const x = w as Waiting | null;
  return !!x && typeof x === "object" && [x.key, x.user, x.entity, x.name].every((v) => typeof v === "string") && typeof x.at === "number";
};
function all(): Waiting[] {
  if (cache) return cache;
  const out: Waiting[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(PRE)) continue;
      try { const w: unknown = JSON.parse(localStorage.getItem(k) ?? "null"); if (isWaiting(w)) out.push(w); } catch { /* not ours */ }
    }
  } catch { /* no storage in this browser */ }
  return (cache = out.filter((w) => w.user === me).sort((a, b) => a.at - b.at));
}
function tell() { cache = null; shown = null; notes = null; listeners.forEach((f) => f()); }
/** A log goes before the pages kept to open quickly: when there is no room, those go. */
function put(key: string, text: string): boolean {
  try { localStorage.setItem(key, text); return true; } catch { forgetPages(); }
  try { localStorage.setItem(key, text); return true; } catch { return false; }
}
function write(w: Waiting): boolean {
  if (!put(PRE + w.key, JSON.stringify(w))) return false;
  tell();
  return true;
}
function drop(key: string) {
  try { localStorage.removeItem(PRE + key); } catch { /* nothing was kept then */ }
  failed.delete(key);
  tell();
}

// What people see. A log that is being sent and simply arrives never shows as waiting.
const NONE: Waiting[] = [];
let shown: Waiting[] | null = null;
const visible = () => (shown ??= all().filter((w) => !w.back && (!w.tried || failed.has(w.key) || !!w.refused || Date.now() - w.at > PATIENCE)));
const subscribe = (f: () => void) => {
  const other = (e: StorageEvent) => { if (!e.key || e.key.startsWith(PRE) || e.key.startsWith(NOTE)) tell(); };
  if (!listeners.size) window.addEventListener("storage", other);
  listeners.add(f);
  return () => { listeners.delete(f); if (!listeners.size) window.removeEventListener("storage", other); };
};
export const useAllWaiting = () => useSyncExternalStore(subscribe, visible, () => NONE);

/** Arrived, while the page still shows what was there before: ticked until the new page is in. */
let arrived: Waiting[] = [];
export function settle() { if (arrived.length) { arrived = []; tell(); } }

const statusOf = (w: Waiting) => w.way ?? w.log?.status ?? "logged";
/** What was logged on this page since it opened, in order: after the plus closes, the app may offer a list with it. */
let loggedHere: string[] = [];
const noteLogged = (entity: string) => { loggedHere = [...loggedHere.filter((x) => x !== entity), entity]; };
export const forgetLogged = () => { loggedHere = []; };
/** Once what is on its way has arrived, or after four seconds. */
export async function loggedSince(): Promise<string[]> {
  for (let i = 0; i < 20 && (busy.size || onWay.size); i++) await new Promise((r) => setTimeout(r, 200));
  return loggedHere;
}

let perThing: { of: Waiting[]; by: Map<string, Waiting[]> } | null = null;
function waitsFor(entity: string, status: "logged" | "wishlisted" | Way) {
  const of = visible();
  if (!of.length && !arrived.length && !onWay.size) return NONE;
  if (perThing?.of !== of) {
    const by = new Map<string, Waiting[]>();
    for (const w of new Set([...of, ...arrived, ...all().filter((x) => onWay.has(x.key) && !x.back)])) if (!w.refused) by.set(`${w.entity} ${statusOf(w)}`, [...(by.get(`${w.entity} ${statusOf(w)}`) ?? []), w]);
    perThing = { of, by };
  }
  return perThing.by.get(`${entity} ${status}`) ?? NONE;
}
/** What waits for one thing. What was refused is no tick: the server doesn't have it and won't. */
export const useWaiting = (entity: string, status: "logged" | "wishlisted" | Way) => useSyncExternalStore(subscribe, () => waitsFor(entity, status), () => NONE);
/** How many of these the page doesn't count yet. */
export const useHowMany = (entities: string[], status: "logged" | Way) => useSyncExternalStore(subscribe, () => entities.filter((e) => waitsFor(e, status).length).length, () => 0);
/** The logs that waited on this page and arrived, by their key: for who goes on filling them in. */
const became = new Map<string, string>();
export const logOf = (key: string) => became.get(key) ?? null;
export const waitingFor = (entity: string) => all().filter((w) => w.entity === entity && !w.back && !w.refused);

const NO_NOTES: Noted[] = [];
let notes: Noted[] | null = null;
function allNoted(): Noted[] {
  if (notes) return notes;
  const out: Noted[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(NOTE)) continue;
      try { const w: unknown = JSON.parse(localStorage.getItem(k) ?? "null"); if (isWaiting({ entity: "", ...(w as object) })) out.push(w as Noted); } catch { /* not ours */ }
    }
  } catch { /* no storage in this browser */ }
  return (notes = out.filter((w) => w.user === me).sort((a, b) => a.at - b.at));
}
/** The names written down here, oldest first. */
export const useNoted = () => useSyncExternalStore(subscribe, allNoted, () => NO_NOTES);
export function writeDown(name: string): boolean {
  if (!me) return false;
  const n: Noted = { key: newKey(), user: me, name, at: Date.now(), log: null };
  if (!put(NOTE + n.key, JSON.stringify(n))) return false;
  tell();
  return true;
}
export function dropNoted(key: string) {
  try { localStorage.removeItem(NOTE + key); } catch { /* nothing was kept then */ }
  tell();
}
/** This is the one: from here on it is a log like any other. It keeps its key, so picking twice still saves once. */
export function pickNoted(n: Noted, thing: { id: string; name: string; /** Logged before, and it can be again. */ another: boolean }): boolean {
  const log = thing.another ? { status: "logged" as const, ...n.log, another: true } : n.log;
  if (!write({ key: n.key, user: n.user, entity: thing.id, name: thing.name, at: n.at, log, tried: false })) return false;
  dropNoted(n.key);
  void flush();
  return true;
}

/** Who is signed in, as the page says. Without that nothing is kept. */
export function setMe(id: string | null) {
  me = id;
  // For the page without a connection, which can't ask.
  try { if (id) localStorage.setItem(ME, id); else localStorage.removeItem(ME); } catch { /* then that page can't log */ }
  tell();
}

export function newKey() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const h = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Keeps a new log on this device, sends it with `send`, and forgets it once it arrived. "waiting": it didn't arrive or nobody
 * knows; it is safe here and goes again by itself.
 */
export async function keepAndSend<R extends { ok: boolean; refused?: boolean }>(
  { entity, name, log = null, way = null }: { entity: string; name: string; log?: LogInput | null; way?: Way | null }, send: (key: string) => Promise<R>,
): Promise<R | "waiting"> {
  const key = newKey();
  // In order: what waits for this thing goes first, or a tick could land after its own details.
  const later = navigator.onLine === false || waitingFor(entity).length > 0;
  const { entityId: _, ...rest } = log ?? {} as LogInput;
  void _;
  const kept = me !== null && write({ key, user: me, entity, name, at: Date.now(), log: log && rest, ...(way ? { way } : {}), tried: !later });
  if (kept && later) { if (navigator.onLine) void flush(); return "waiting"; }
  if (kept) {
    busy.set(key, Date.now());
    setTimeout(() => { if (all().some((w) => w.key === key)) tell(); }, PATIENCE + 50);
  }
  const from = performance.now();
  try {
    const r = await send(key);
    if (r.ok && !log) tickTook(performance.now() - from);
    if (!kept) return r;
    if (r.ok || r.refused) {
      busy.delete(key);
      // Taken back while it was on its way: then the server hears that next.
      if (all().some((w) => w.key === key && w.back)) void flush(); else drop(key);
      if (r.ok && log?.status !== "wishlisted") { noteLogged(entity); onTick(entity); }
      return r;
    }
  } catch (e) {
    unstable_rethrow(e); // Signed out: on to the sign-in page. The log goes once they are back.
    if (!kept) return { ok: false } as R;
  } finally {
    busy.delete(key);
  }
  failed.add(key);
  tell();
  again();
  return "waiting";
}

/**
 * A tick on a list. It goes to /send, not through a server action: that one only answers together with the whole page drawn
 * again, which takes a second or more on a long list, and until then nothing else on the page moves on. Here the tick is in as
 * soon as it is saved, and the page follows by itself. Null: nothing can be kept here, so it has to go another way.
 */
export function tickNow({ entity, name, log, way }: { entity: string; name: string; log: LogInput | null; way: Way | null }): Promise<"saved" | "waiting" | "refused"> | null {
  const key = newKey(), later = navigator.onLine === false || waitingFor(entity).length > 0;
  const { entityId: _, ...rest } = log ?? {} as LogInput;
  void _;
  if (me === null) return null;
  const w: Waiting = { key, user: me, entity, name, at: Date.now(), log: log && rest, ...(way ? { way } : {}), tried: !later };
  if (!write(w)) return null;
  if (later) { if (navigator.onLine) void flush(); return Promise.resolve("waiting"); }
  busy.set(key, w.at);
  const from = performance.now();
  const sent = post(w).then((answer) => {
    if (answer?.state === "saved") tickTook(performance.now() - from);
    busy.delete(key); onWay.delete(key);
    // Taken back while it was on its way: then the server hears that next.
    const back = all().some((x) => x.key === key && x.back);
    if (answer?.state === "saved" || answer?.state === "refused") {
      if (back) { void flush(); return "saved"; }
      if (answer.state === "saved") { arrived.push(w); if (answer.id) became.set(key, answer.id); }
      drop(key);
      if (answer.state === "refused") return "refused";
      onNews({ sent: [], signIn: false, ticked: true });
      if (statusOf(w) !== "wishlisted") { noteLogged(entity); onTick(entity); }
      return "saved";
    }
    failed.add(key);
    tell();
    if (answer?.state === "signin") onNews({ sent: [], signIn: true }); else again();
    return "waiting";
  });
  onWay.set(key, { entity, sent });
  tell();
  return sent;
}
/** A tick of this thing that is still on its way, to wait for before opening its page. */
export const onItsWay = (entity: string) => [...onWay.values()].find((w) => w.entity === entity)?.sent ?? null;

/** Takes something back that waits. If it may have arrived already, the server is told first. */
export function takeBack(w: Waiting) {
  arrived = arrived.filter((x) => x.key !== w.key);
  if (w.tried) { write({ ...w, back: true, refused: undefined }); void flush(); } else drop(w.key);
}
/** Tries something the server refused once more. */
export function tryAgain(w: Waiting) { write({ ...w, refused: undefined }); void flush(); }

export type Sent = { w: Waiting; answer: SendAnswer };
type News = { sent: Sent[]; /** The server says they are signed out, or somebody else. */ signIn: boolean; /** A tick from this page is in: only the page has to follow. */ ticked?: boolean };
let onNews: (n: News) => void = () => {};
export const setOnNews = (f: (n: News) => void) => { onNews = f; };

/** Something was just ticked and saved: a short list may have moved. */
let onTick: (entity: string | null) => void = () => {};
export const setOnTick = (f: (entity: string | null) => void) => { onTick = f; };
/** For a log that was there already, such as one that was saved for later. */
export const ticked = (entity: string) => onTick(entity);
/** Asks whether a list was finished in another way than by one tick. */
export const settleFinished = () => onTick(null);

let soon: ReturnType<typeof setTimeout> | undefined;
/** Something was changed outside a server action: the page is drawn again in a moment, once for several changes in a row. */
export function drawSoon() {
  clearTimeout(soon);
  soon = setTimeout(() => onNews({ sent: [], signIn: false, ticked: true }), 700);
}

let timer: ReturnType<typeof setTimeout> | undefined, wait = 15_000;
/** Once more in a while, less often each time. Coming back online or to the app starts over. */
function again() {
  clearTimeout(timer);
  timer = setTimeout(() => { if (document.visibilityState === "visible") void flush(true); }, wait);
  wait = Math.min(wait * 2, 300_000);
}

let running = false;
/** Sends what waits, one by one and oldest first. Without an answer it stops there. */
export async function flush(quiet = false): Promise<void> {
  if (running || !me || navigator.onLine === false) return;
  if (!quiet) wait = 15_000;
  running = true;
  const sent: Sent[] = [], stuck = new Set<string>();
  let signIn = false, missed = false;
  try {
    for (let w = next(stuck); w; w = next(stuck)) {
      const since = busy.get(w.key);
      if (since && Date.now() - since < GIVE_UP) { stuck.add(w.entity); missed = true; continue; }
      // Written down before it goes: from here on it may have arrived.
      if (!w.tried) write((w = { ...w, tried: true }));
      failed.add(w.key);
      const answer = await post(w);
      if (!answer) { missed = true; break; }
      // The connection is fine, so one log that can't go now doesn't hold up the others.
      if (answer.state === "later") { missed = true; stuck.add(w.entity); continue; }
      if (answer.state === "signin") { signIn = true; break; }
      const newest = all().find((x) => x.key === w!.key);
      if (answer.state === "refused") { stuck.add(w.entity); if (newest && !newest.back) write({ ...newest, refused: answer.why }); else drop(w.key); continue; }
      // Taken back while it was on its way: then the server hears that next.
      if (newest?.back && !w.back) continue;
      if (answer.state === "saved") { arrived.push(w); if (answer.id) became.set(w.key, answer.id); }
      drop(w.key);
      sent.push({ w, answer });
    }
  } finally {
    running = false;
    tell();
  }
  if (missed) again();
  if (sent.length || signIn) onNews({ sent, signIn });
}
const next = (stuck: Set<string>) => all().find((w) => !stuck.has(w.entity) && (!w.refused || w.back));

async function post(w: Waiting): Promise<SendAnswer | null> {
  try {
    const r = await fetch("/send", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(w), cache: "no-store",
      ...(typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(20_000) } : {}),
    });
    // The sign-in page of a hotel's wifi also answers, but not like this.
    const a = await r.json() as SendAnswer | null;
    return a && ["saved", "taken_back", "kept", "signin", "refused", "later"].includes(a.state) ? a : null;
  } catch { return null; }
}
