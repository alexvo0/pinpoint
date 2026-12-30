import { headers } from "next/headers";

/** User agents that are surely a phone. A tablet or a narrow window on a computer is not. */
const PHONE = /iPhone|iPod|Android.+Mobile/;

/**
 * True when the request surely comes from a phone, which never shows the computer half of a page. Those halves load a
 * whole list, so skipping them saves the slowest reads. Tablets and anything unknown get the full page; CSS still decides.
 */
export async function onPhone(): Promise<boolean> {
  const h = await headers();
  return h.get("sec-ch-ua-mobile") === "?1" || PHONE.test(h.get("user-agent") ?? "");
}
