/** What friends get, from most to least (Alex, 30 Dec 2026): lists and which things, lists and only how many, or only what is pinned. */
export const FRIENDS_SEE = ["ticks", "counts", "pins"] as const;
export type FriendsGet = (typeof FRIENDS_SEE)[number];
/** What everybody else gets. Never more than friends. "nothing": the profile is closed, and nobody finds it by name. */
export const OTHERS_SEE = ["counts", "pins", "nothing"] as const;
export type OthersGet = (typeof OTHERS_SEE)[number];

export const GET_NAME: Record<FriendsGet | OthersGet, string> = { ticks: "My lists and ticks", counts: "My lists and counts", pins: "Only my pins", nothing: "Nothing" };
/** Wherever somebody asks or says yes. It says what they chose. */
export const FRIENDS_LINE: Record<FriendsGet, string> = { ticks: "Friends see your lists and ticks.", counts: "Friends see your lists and counts.", pins: "Friends see only your pins." };

export const friendsGet = (kept: string | null | undefined): FriendsGet => FRIENDS_SEE.find((k) => k === kept) ?? "ticks";
export const othersGet = (me: { profile_public: boolean; show_lists: boolean }): OthersGet => (!me.profile_public ? "nothing" : me.show_lists ? "counts" : "pins");

/** Both together after a choice: friends never see less than everybody else, so the other one goes along when it has to. */
export function afterChoice(now: { friends: FriendsGet; others: OthersGet }, chosen: { friends?: FriendsGet; others?: OthersGet }): { friends: FriendsGet; others: OthersGet } {
  const next = { ...now, ...chosen };
  if (next.friends !== "pins" || next.others !== "counts") return next;
  return chosen.others ? { ...next, friends: "counts" } : { ...next, others: "pins" };
}
