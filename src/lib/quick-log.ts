import { unstable_rethrow } from "next/navigation";
import { removeLog, saveLog, saveWay, setTick, type SaveResult } from "@/app/actions";
import type { LogInput } from "@/lib/log-input";
import type { PhotosTo } from "@/lib/own-photos";
import { drawSoon, keepAndSend, logOf, takeBack, waitingFor } from "@/lib/waiting";
import type { Way } from "@/lib/ways";

export type Details = Omit<Partial<LogInput>, "entityId" | "logId" | "another" | "status">;
const merge = (a: Details, b: Details): Details => ({ ...a, ...b, ...((a.fields || b.fields) && { fields: { ...a.fields, ...b.fields } }) });
const failed = (e: unknown): SaveResult => { unstable_rethrow(e); return { ok: false }; };

/** Adds to a log that is there. The page follows by itself, once for several details in a row. */
async function addToLog(log: string, entity: string, more: Details): Promise<SaveResult> {
  const r = await fetch("/details/save", { method: "POST", headers: { "Content-Type": "application/json" }, // What was emptied goes along as null, or JSON would leave it out and the old value would stay.
    body: JSON.stringify({ log, entity, more }, (_, v: unknown) => v ?? null), cache: "no-store" }).catch(() => null);
  if (r?.status === 401) window.location.href = new URL(`/login?next=${encodeURIComponent(window.location.pathname)}`, window.location.origin).toString();
  const said = r?.ok ? await r.json().catch(() => null) as SaveResult | null : null;
  if (said?.ok) drawSoon();
  return said ?? { ok: false };
}

/**
 * One log that is filled in bit by bit right after a tick, each bit saved by itself. What is asked goes one after the other, so
 * a date can't overtake the tick. Without a connection the log waits on this device with everything so far
 * (src/lib/waiting.ts); once the server has it, a change goes to that log.
 */
export class QuickLog {
  /** What the server doesn't have yet. */ private open: Details = {};
  private id: string | null = null;
  private key: string | null = null;
  private line: Promise<unknown> = Promise.resolve();
  constructor(private thing: { id: string; name: string; way: Way | null }, /** A visit beside the ones there are. */ private another = false,
    /** Everything filled in so far. */ private all: Details = {}, /** The log, when it is there already. */ log: string | null = null) { this.id = log; }

  /** Everything asked so far is done. */ settled() { return this.line; }
  get bare() { return !Object.keys(this.all).length; }
  private then<T>(f: () => Promise<T>): Promise<T> {
    const next = this.line.then(f);
    this.line = next.catch(() => {});
    return next;
  }

  tick() {
    return this.then(async () => {
      const { id, name, way } = this.thing;
      const r = await keepAndSend({ entity: id, name, way }, (key) => setTick(id, true, "/", key, way));
      return r === "waiting" || r.ok;
    });
  }

  /** Saves these details with it. False: it isn't saved; the next one, or `save({})`, tries again. */
  save(more: Details): Promise<boolean> {
    this.all = merge(this.all, more);
    this.open = merge(this.open, more);
    return this.then(async () => {
      const now = this.open;
      if (this.id && !Object.keys(now).length) return true;
      const r = await this.send(now);
      // What was filled in while this was on its way still has to go.
      if (r) this.open = Object.fromEntries(Object.entries(this.open).filter(([k, v]) => !(k in now) || JSON.stringify(v) !== JSON.stringify(now[k as keyof Details])));
      return r;
    });
  }
  private async send(more: Details): Promise<boolean> {
    const { id, name, way } = this.thing;
    if (way === "spotted") {
      const waits = waitingFor(id).filter((w) => w.way === way);
      if (!waits.length) return (await saveWay(id, way, more).catch(failed)).ok;
      waits.forEach(takeBack);
      const all = this.all, r = await keepAndSend<SaveResult>({ entity: id, name, way, log: { ...all, entityId: id, status: "logged" } },
        async (key) => { const t = await setTick(id, true, "/", key, way); return t.ok ? saveWay(id, way, all) : t; });
      return r === "waiting" || r.ok;
    }
    const waits = waitingFor(id).filter((w) => !w.way);
    if (!this.id && !waits.length && this.key) this.id = logOf(this.key);
    if (this.id) return (await addToLog(this.id, id, more)).ok;
    // It still waits here: then it goes with everything at once.
    waits.forEach(takeBack);
    const log: LogInput = { ...this.all, entityId: id, status: "logged", another: this.another };
    const r = await keepAndSend<SaveResult>({ entity: id, name, log }, (key) => saveLog(log, key));
    if (r === "waiting") { this.key = waitingFor(id).filter((w) => !w.way).at(-1)?.key ?? null; return true; }
    this.id = r.id ?? null;
    return r.ok;
  }

  /** What photos go with. Null while it waits for a connection. */
  async photosTo(): Promise<PhotosTo | null> {
    const { id, way } = this.thing;
    if (way === "spotted") return waitingFor(id).some((w) => w.way === way) ? null : { entity: id, way };
    if (!this.id) await this.save({});
    return this.id;
  }

  remove(): Promise<boolean> {
    return this.then(async () => {
      const { id, way } = this.thing, waits = waitingFor(id);
      if (!this.id && !waits.length && this.key) this.id = logOf(this.key);
      const ok = !this.id || (await removeLog(this.id).catch((e: unknown) => failed(e))).ok;
      if (!ok) return false;
      waits.forEach(takeBack);
      if (!waits.length && (way || !this.id) && !(this.another && !way)) {
        if (!(await setTick(id, false, "/", undefined, way, true).catch((e: unknown) => failed(e))).ok) return false;
      }
      this.id = this.key = null;
      this.open = this.all;
      return true;
    });
  }
}
