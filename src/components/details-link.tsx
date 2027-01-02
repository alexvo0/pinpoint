"use client";

import { useEffect, useState, type ComponentProps } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UnlogHost } from "@/components/unlog-ask";
import { useFresh, type Off } from "@/components/row-text";
import { loadDetails, useDetailsCode } from "@/lib/details-code";

type Asked = { id: string; name: string; /** Below the name, so two of one name can be told apart. */ where: string | null; /** Closed again, after something was filled in. */ onFilled?: () => void; /** Takes the log off. */ off?: Off };
let show: ((of: Asked) => void) | null = null;

/** Opens the details of something logged: below its row while adding, else in the small pop-up. False: nothing here can show them. */
export function useDetails(id: string, name: string, off?: Off) {
  const row = useFresh();
  return (el: HTMLElement) => {
    if (row?.toggle) { row.toggle(); return true; }
    if (row?.open()) return true;
    show?.({ id, name, where: el.closest<HTMLElement>("[data-where]")?.dataset.where || null, onFilled: () => row?.setFresh(false), off: off ?? row?.off });
    return !!show;
  };
}

/** To the details of what somebody logged. It stays a link, for a new tab or before the page is awake. */
export function DetailsLink({ entityId, name, off, ...rest }: Omit<ComponentProps<typeof Link>, "href" | "onClick"> & { entityId: string; name: string; /** Outside a row of a list. */ off?: Off }) {
  const open = useDetails(entityId, name, off), row = useFresh();
  return (
    <Link {...rest} href={`/e/${entityId}?log=1`} prefetch={false} {...(row?.toggle ? { "aria-expanded": row.unfolded } : { "aria-haspopup": "dialog" })} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (open(e.currentTarget)) e.preventDefault();
    }} />
  );
}

/**
 * The one pop-up behind every pencil (Alex, 28 Dec 2026). It hangs on the layout and not on the row: a row can leave the list
 * as soon as its tick is saved, and what somebody is filling in should not go with it.
 */
export function DetailsHost() {
  const path = usePathname(), [at, setAt] = useState<(Asked & { path: string }) | null>(null);
  const code = useDetailsCode(!!at);
  useEffect(() => {
    const mine = (of: Asked) => setAt({ ...of, path });
    show = mine;
    return () => { if (show === mine) show = null; };
  }, [path]);
  // Fetched before it is needed, so the first tap opens at once.
  useEffect(() => { const soon = setTimeout(() => void loadDetails().catch(() => {}), 1500); return () => clearTimeout(soon); }, []);
  // Another page: gone, also after the back button of a phone.
  if (at && at.path !== path) setAt(null);
  return <>{at && code && <code.DetailsSheet key={at.id} {...at} onClose={(filled) => { setAt(null); if (filled) at.onFilled?.(); }} />}<UnlogHost /></>;
}
