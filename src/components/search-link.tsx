import Link from "next/link";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";

/** The way into search on a phone. A computer has the search box in the bar on top. */
export function SearchLink() {
  return (
    <Link href="/explore?find=" className="mt-4 flex min-h-12 items-center gap-2 rounded-full border border-edge bg-pill px-3.5 text-mut desk:hidden">
      <MagnifyingGlass size={20} aria-hidden />Search lists, places and things
    </Link>
  );
}
