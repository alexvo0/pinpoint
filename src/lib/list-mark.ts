import { APP_NAME } from "@/lib/site";

// Who made a list and who approved it. The mark is always worked out from these facts, never stored.
export type Mark = "pinpoint" | "approved" | "unapproved" | "organisation";

export const MARK_LABEL: Record<Mark, string> = {
  pinpoint: `Created by ${APP_NAME}`, approved: `Approved by ${APP_NAME}`,
  unapproved: "Not approved", organisation: "Approved by the organisation",
};

export type MakerFacts = {
  visibility: string; owner_id: string | null; maker_org_id: number | null;
  review_state: string; org_approved_at: string | null; yours_first: boolean; /** Off: everything there is of a kind, such as Countries, so nobody chose what is on it. */ picked: boolean;
};
/** Columns `markOf` needs, for a PostgREST select on lists. */
export const MARK_COLS = "visibility,owner_id,maker_org_id,review_state,org_approved_at,yours_first,picked";

/**
 * Gold: the organisation itself approved it. Purple: Pinpoint made it. White: Pinpoint approved it.
 * Grey: nobody did, or it is a list of ours that a computer made and nobody checked yet. A list that is private or only for friends has no mark,
 * and neither has one of ours that is only facts: a catalogue, or everything there is of a kind, such as Countries (Alex, 26 Dec 2026).
 * Following an organisation's list (based_on_org_id) never changes the mark.
 */
export function markOf(l: MakerFacts): Mark | null {
  if (l.visibility !== "public") return null;
  if (l.org_approved_at) return "organisation";
  if (!l.owner_id && !l.maker_org_id) return l.yours_first || !l.picked ? null : l.review_state === "unchecked" ? "unapproved" : "pinpoint";
  return l.review_state === "approved" ? "approved" : "unapproved";
}

/** A source that is an Instagram account gets the Instagram logo beside its name. */
export const onInstagram = (u: string | null | undefined) => /^https:\/\/(www\.)?instagram\.com\//i.test(u ?? "");

/** Only web addresses become links; people can fill in this field. */
export const webUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);
