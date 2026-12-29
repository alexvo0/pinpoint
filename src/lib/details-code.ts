"use client";

import { useEffect, useState } from "react";

type Code = typeof import("@/components/row-details");
let code: Code | null = null;
/** What the pencil opens, loaded apart from the page and kept: `lazy()` would show it a third of a second late the first time. */
export const loadDetails = () => import("@/components/row-details").then((m) => (code = m));
export function useDetailsCode(wanted: boolean): Code | null {
  const [, came] = useState(0);
  useEffect(() => { if (wanted && !code) void loadDetails().then(() => came(1), () => {}); }, [wanted]);
  return code;
}
