import Link from "next/link";

const LINK = "tap-tall relative inline-block font-medium text-acc";
/** Wherever somebody signs in: both pages, in as few words as possible. */
export const PrivacyLinks = () => <span className="whitespace-nowrap"><Link href="/privacy" className={LINK}>Privacy</Link> and <Link href="/terms" className={LINK}>terms</Link></span>;
