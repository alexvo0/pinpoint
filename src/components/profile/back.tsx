import Link from "next/link";
import { CaretLeft } from "@phosphor-icons/react/dist/ssr";

export function Back({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} aria-label={label} className="inline-flex size-11 items-center justify-center rounded-full border border-cl bg-card hover:bg-bg">
      <CaretLeft size={20} aria-hidden />
    </Link>
  );
}
