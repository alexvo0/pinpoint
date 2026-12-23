import { headers } from "next/headers";

/**
 * True when the request surely comes from a phone, which never shows the computer half of a page. Those halves load a
 * whole list, so skipping them saves the slowest reads. Tablets and anything unknown get the full page; CSS still decides.
 */
export async function onPhone(): Promise<boolean> {
  const h = await headers();
  return h.get("sec-ch-ua-mobile") === "?1" || /iPhone|iPod|Android.+Mobile/.test(h.get("user-agent") ?? "");
}
