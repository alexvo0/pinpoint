import { nameWidth } from "@/lib/name-width";

/** A name on one line: a long one gets a little smaller, from 16 to 14px, and only then is it cut off. */
export function FitName({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span className={`block [container-type:inline-size] ${className}`}>
      <span className="block truncate font-medium leading-6" style={{ fontSize: `clamp(14px, calc(100cqw / ${nameWidth(name)}), 16px)` }}>{name}</span>
    </span>
  );
}

/** Branches of one chain differ only in the address: "McDonald's Amsterdam, Damrak 8" gives the address a line of its own. */
export function branchOf(type: string, name: string): { name: string; address: string | null } {
  const at = type === "mcdonalds" ? name.indexOf(", ") : -1;
  return at < 0 ? { name, address: null } : { name: name.slice(0, at), address: name.slice(at + 2) };
}
