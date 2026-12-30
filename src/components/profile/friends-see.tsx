import Link from "next/link";
import { FRIENDS_LINE, type FriendsGet } from "@/lib/who-sees";

/** Where somebody chooses what friends see: opens that part of Settings. */
export const FRIENDS_SEE = "/settings#friends";

/** Wherever somebody says yes to a friend, or asks one: what that friend sees from then on, as they chose it (Alex, 30 Dec 2026). */
export function FriendsSee({ see, className = "" }: { /** What they chose. */ see: FriendsGet; className?: string }) {
  return <p className={`text-sm text-mut ${className}`}>{FRIENDS_LINE[see]} <Link href={FRIENDS_SEE} className="tap-tall relative font-medium text-acc">Change</Link></p>;
}
