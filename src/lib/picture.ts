import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Hue } from "@/lib/categories";

// What the pictures we draw to share have in common: of a profile, and of a list.

// A picture can't read the tokens in globals.css, so the middle and deep colours of the light look stand here.
export const COLOURS: Record<Hue, [mid: string, deep: string]> = {
  cycling: ["#E2A526", "#875B06"], lego: ["#E88B4E", "#9F450A"], burger: ["#E79A45", "#96501B"], cars: ["#5FB4BE", "#196B75"],
  travel: ["#7FA9E6", "#2E62B0"], nature: ["#64B587", "#2F7350"], motor: ["#E2776F", "#AD3B34"], football: ["#93B95C", "#4D6B26"],
  food: ["#E29A62", "#96501B"], music: ["#CC79A6", "#93426E"], film: ["#DE7F92", "#A93550"], book: ["#B79B70", "#6F5630"],
  art: ["#8796AF", "#47587A"], any: ["#A3A7B5", "#535766"],
};

const font = (file: string) => readFile(join(process.cwd(), "src/assets/fonts", file));

/** The photo inside the picture itself. When it doesn't load, the letter stands there. */
export async function inline(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!r.ok || !r.headers.get("content-type")?.startsWith("image/jpeg")) return null;
    return `data:image/jpeg;base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
  } catch { return null; }
}

/** The letters of the app. Their files go along through `outputFileTracingIncludes`. */
export async function fonts() {
  const [display, regular, bold] = await Promise.all([font("FunnelDisplay-SemiBold.ttf"), font("Geist-Regular.ttf"), font("Geist-SemiBold.ttf")]);
  return [
    { name: "Funnel", data: display, weight: 600 as const, style: "normal" as const },
    { name: "Geist", data: regular, weight: 400 as const, style: "normal" as const },
    { name: "Geist", data: bold, weight: 600 as const, style: "normal" as const },
  ];
}
