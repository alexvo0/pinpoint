import "server-only";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { CategoryIcon } from "@/components/icon";
import { listLook } from "@/lib/categories";
import { photoUrl } from "@/lib/images";
import { listPhoto, SPONSORED } from "@/lib/own-lists";
import type { OpenList } from "@/lib/own-lists-data";
import { COLOURS, fonts, inline } from "@/lib/picture";
import { APP_NAME } from "@/lib/site";

const W = 1200, H = 630;

/** A photo on a list, cut to size and as a jpeg: what draws the picture can't read the format our photos are in. */
export async function listPhotoAs(path: string, width: number, height: number, small = false): Promise<string | null> {
  try {
    const r = await fetch(listPhoto(path, small), { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const jpg = await sharp(Buffer.from(await r.arrayBuffer())).resize(width, height, { fit: "cover" }).jpeg({ quality: 80 }).toBuffer();
    return `data:image/jpeg;base64,${jpg.toString("base64")}`;
  } catch { return null; }
}
/** The photo its maker chose, else that on the first thing that has one. */
export const coverOf = (l: OpenList): string | null => l.cover ?? l.page.rows.flatMap((r) => l.photos?.[r.id]?.[0] ?? [])[0] ?? null;

/** What a chat or post shows with the link to a list: its cover, else its icon large on its own colour. */
export async function listPicture(l: OpenList, open: boolean): Promise<Response> {
  const path = coverOf(l), [photo, face, letters] = await Promise.all([path ? listPhotoAs(path, W, H) : null, inline(photoUrl(l.maker?.photo)), fonts()]);
  const look = listLook(l.category, l), [mid, deep] = COLOURS[look.hue], long = l.name.length;
  const png = new ImageResponse(
    <div style={{ display: "flex", position: "relative", width: "100%", height: "100%", fontFamily: "Geist", color: "#fff", backgroundImage: `linear-gradient(120deg, ${deep}, ${mid})` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo ? <img src={photo} alt="" width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }} />
        : <div style={{ display: "flex", position: "absolute", right: -40, bottom: -70, opacity: 0.28 }}><CategoryIcon name={look.icon} size={560} weight="fill" /></div>}
      {photo && <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: W, height: H, backgroundImage: "linear-gradient(90deg, rgba(10,6,28,.78), rgba(10,6,28,.35) 55%, rgba(10,6,28,0) 85%)" }} />}
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 860, height: "100%", padding: "56px 60px" }}>
        <div style={{ display: "flex", alignItems: "center", fontSize: 34, fontWeight: 600 }}>
          {face
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={face} alt="" width={64} height={64} style={{ borderRadius: 32, objectFit: "cover", marginRight: 18 }} />
            : <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 64, height: 64, borderRadius: 32, marginRight: 18, backgroundColor: "rgba(255,255,255,.22)" }}>{[...l.by][0]?.toUpperCase()}</div>}
          <div style={{ display: "block", lineClamp: 1, maxWidth: 560 }}>{l.by}</div>
          {l.paid && <div style={{ display: "flex", marginLeft: 20, fontSize: 28, fontWeight: 400, color: "rgba(255,255,255,.8)", transform: "skewX(-10deg)" }}>{SPONSORED}</div>}
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "block", lineClamp: 3, fontFamily: "Funnel", fontSize: long > 44 ? 68 : long > 22 ? 86 : 108, lineHeight: 1.03, letterSpacing: "-0.03em" }}>{l.name}</div>
          <div style={{ display: "flex", marginTop: 26, fontSize: 32, color: "rgba(255,255,255,.86)" }}>{`${l.page.total.toLocaleString("en")} to tick off on ${APP_NAME}`}</div>
        </div>
      </div>
    </div>,
    { width: W, height: H, fonts: letters },
  );
  // A chat leaves out a picture that is too heavy, and a photo as a png is ten times as heavy.
  const jpg = await sharp(Buffer.from(await png.arrayBuffer())).jpeg({ quality: 82 }).toBuffer();
  return new Response(new Uint8Array(jpg), { headers: { "content-type": "image/jpeg", ...(open ? { "cache-control": "public, max-age=600" } : { "cache-control": "private, no-store", "x-robots-tag": "noindex" }) } });
}
