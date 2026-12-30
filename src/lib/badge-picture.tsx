import "server-only";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { CategoryIcon } from "@/components/icon";
import { listLook, type ListLook } from "@/lib/categories";
import { yearsText } from "@/lib/finished";
import { SPONSORED } from "@/lib/own-lists";
import { COLOURS, fonts } from "@/lib/picture";
import { APP_NAME } from "@/lib/site";

const W = 1080, H = 1920;

/** The badge of a finished list for a story: "All 25, 2016 to 2026", its name and the badge. */
export async function badgePicture(l: { name: string; category: string | null; look: ListLook; count: number; year: number | null; from: number | null; to: number | null; paid: boolean }): Promise<Response> {
  const look = listLook(l.category, l.look), [mid, deep] = COLOURS[look.hue], long = l.name.length, years = yearsText(l), side = 440;
  const png = new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", padding: "250px 80px 220px", fontFamily: "Geist", color: "#fff", backgroundImage: "linear-gradient(160deg, #3D2C94, #120E26)" }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {l.paid && <div style={{ display: "flex", marginBottom: 20, fontSize: 34, opacity: 0.85, transform: "skewX(-10deg)" }}>{SPONSORED}</div>}
        <div style={{ display: "flex", marginBottom: 18, fontSize: 48, opacity: 0.8 }}>{`All ${l.count.toLocaleString("en")}${years ? `, ${years}` : ""}`}</div>
        <div style={{ display: "block", lineClamp: 4, fontFamily: "Funnel", fontSize: long > 44 ? 88 : long > 24 ? 108 : 132, lineHeight: 1.02, letterSpacing: "-0.03em" }}>{l.name}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        <div style={{ display: "flex", position: "relative", width: 640, height: 640, alignItems: "center", justifyContent: "center" }}>
          <div style={{ display: "flex", position: "absolute", left: (640 - side) / 2, top: (640 - side) / 2, width: side, height: side, borderRadius: side * 0.33, transform: "rotate(45deg)", border: "16px solid rgba(255,255,255,.5)", backgroundImage: `linear-gradient(135deg, ${mid}, ${deep})` }} />
          <div style={{ display: "flex" }}><CategoryIcon name={look.icon} size={230} weight="fill" /></div>
        </div>
        {l.year && <div style={{ display: "flex", marginTop: -70, padding: "12px 34px", borderRadius: 60, backgroundColor: "#fff", color: "#1C1638", fontSize: 52, fontWeight: 600 }}>{String(l.year)}</div>}
      </div>
      <div style={{ display: "flex", fontFamily: "Funnel", fontSize: 58, letterSpacing: "-0.03em" }}>{APP_NAME.toLowerCase()}</div>
    </div>,
    { width: W, height: H, fonts: await fonts() },
  );
  const jpg = await sharp(Buffer.from(await png.arrayBuffer())).jpeg({ quality: 88 }).toBuffer();
  return new Response(new Uint8Array(jpg), { headers: { "content-type": "image/jpeg", "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
}
