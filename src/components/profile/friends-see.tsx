import Link from "next/link";

/** Where somebody chooses what friends see: opens that part of Settings. */
export const FRIENDS_SEE = "/settings#friends";

/** Wherever somebody says yes to a friend, or asks one: what that friend sees from then on (Alex, 30 Dec 2026). */
export function FriendsSee({ className = "" }: { className?: string }) {
  return <p className={`text-sm text-mut ${className}`}>Friends see your lists and ticks. <Link href={FRIENDS_SEE} className="tap-tall relative font-medium text-acc">Change</Link></p>;
}
