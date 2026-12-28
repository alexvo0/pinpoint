"use client";

import { useState, type ComponentProps } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { onItsWay } from "@/lib/waiting";

/** To the details of what somebody logged. Right after a tick it waits until that is saved, or its page would not know the log yet. */
export function DetailsLink({ entityId, className = "", ...rest }: Omit<ComponentProps<typeof Link>, "href" | "onClick"> & { entityId: string; className?: string }) {
  const router = useRouter(), [waits, setWaits] = useState(false), href = `/e/${entityId}?log=1`;
  return (
    <Link {...rest} href={href} className={`${className} ${waits ? "animate-pulse" : ""}`} onClick={(e) => {
      const sent = onItsWay(entityId);
      // A new tab opens as always.
      if (!sent || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      if (waits) return;
      setWaits(true);
      void sent.finally(() => { setWaits(false); router.push(href); });
    }} />
  );
}
