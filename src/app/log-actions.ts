"use server";

import { branchName, getEntity } from "@/lib/data";
import { closedText } from "@/lib/closed";
import { readChoices, type Choice } from "@/lib/choices";
import type { ListLook } from "@/lib/categories";
import { getNearSpot } from "@/lib/nearby";
import { createClient } from "@/lib/supabase/server";

export type LogThing = {
  id: string; name: string; slug: string; type: string; country: string | null; closed: string | null; repeatable: boolean;
  /** From the spot of the phone; without that a distance would say nothing. */ metres: number | null;
  /** Ticked through another log, or logged itself. */ done: boolean; logged: boolean;
  /** For something on none of your lists: a list it is on. */ list: { name: string; slug: string } | null;
};
export type LogThings = {
  mine: LogThing[]; others: LogThing[]; lists: { id: string; name: string; slug: string; type: string | null; look: ListLook; total: number }[];
  /** Nothing has the words typed: this only comes close. */ close: boolean;
  /** What "nearby" goes by: the phone, or a city. Null when nothing tells. */ near: "phone" | string | null;
};

/**
 * What the pop-up behind the plus shows. Without words: things close by, on your lists first. The spot of the phone comes
 * rounded and is used for this answer only; without it the city you seem to be in will do.
 */
export async function logThings(q: string, at: { lat: number; lng: number } | null): Promise<LogThings | null> {
  if (typeof q !== "string") return null;
  const phone = at && [at.lat, at.lng].every((v) => typeof v === "number" && Number.isFinite(v)) && Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180 ? at : null;
  const city = phone ? null : await getNearSpot().catch(() => null);
  const spot = phone ?? city;
  const { data, error } = await (await createClient()).rpc("my_log_things", { p_q: q.trim().slice(0, 80) || null, p_lat: spot?.lat ?? null, p_lng: spot?.lng ?? null });
  if (error || !data) return null;
  type Row = Omit<LogThing, "closed"> & { street: string | null; closed: unknown; reopens: unknown };
  const d = data as { mine: Row[]; others: Row[]; lists: (Omit<LogThings["lists"][number], "look"> & ListLook)[]; close: boolean };
  const thing = ({ street, closed, reopens, ...r }: Row): LogThing =>
    ({ ...r, name: branchName(r.type, r.name, street), closed: closedText(closed, reopens), metres: phone ? r.metres : null });
  return {
    mine: d.mine.map(thing), others: d.others.map(thing), lists: d.lists.map(({ icon, hue, ...l }) => ({ ...l, look: { icon, hue } })),
    close: d.close, near: phone ? "phone" : city?.name ?? null,
  };
}

/** What the log form of one thing asks, with your latest log of it. */
export async function logForm(entityId: string) {
  if (!/^\d{1,18}$/.test(entityId)) return null;
  const e = await getEntity(entityId).catch(() => null);
  if (!e?.signedIn) return null;
  const latest = [...e.logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  return {
    fields: e.fields, currency: e.currency,
    // Things you do once keep their one log; on the others the form is for a new visit.
    edit: e.repeatable ? null : latest,
  };
}
export type LogFormData = NonNullable<Awaited<ReturnType<typeof logForm>>>;

/** Answers for one detail that other things of the category have, for what somebody types. Null when it did not load. */
export async function findChoices(entityId: string, field: string, q: string): Promise<Choice[] | null> {
  if (!/^\d{1,18}$/.test(entityId) || typeof field !== "string" || typeof q !== "string") return null;
  const { data, error } = await (await createClient()).rpc("find_log_choices", { p_entity: Number(entityId), p_field: field, p_q: q.slice(0, 80) });
  return error ? null : readChoices(data);
}
