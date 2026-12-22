"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};
/** A moment in the reader's own time zone. The server doesn't know it, so it draws nothing. */
export function When({ at }: { at: string }) {
  const text = useSyncExternalStore(never, () => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), () => "");
  return <time dateTime={at}>{text}</time>;
}
