import Link from "next/link";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";

/** The way into search on a phone. A computer has the search box in the bar on top. */
export function SearchLink() {
  return (
    <Link href="/search" className="mt-4 flex min-h-12 items-center gap-2 rounded-tabs border border-cl bg-card px-3.5 text-mut desk:hidden">
      <MagnifyingGlass size={20} aria-hidden />Place, list or race track
    </Link>
  );
}
