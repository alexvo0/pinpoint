import "server-only";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { countWord, listLook } from "@/lib/categories";
import { coverOf, listPhotoAs } from "@/lib/list-picture";
import type { OpenList } from "@/lib/own-lists-data";
import { COLOURS, fonts } from "@/lib/picture";
import { SPONSORED } from "@/lib/own-lists";
import { APP_NAME } from "@/lib/site";

const W = 1080, H = 1920;
/** Names on the picture with boxes; the rest is a number. */
const ROWS = 7;

/** "have you been to?" */
const ask = (word: string) => (word === "visited" ? "have you been to?" : word === "owned" ? "do you own?" : `have you ${word}?`);

/** Two pictures for a story, both with room for a link sticker: the cover with a question, or the names with empty boxes (Alex, 27 Dec 2026). */
export async function storyPicture(l: OpenList, kind: "cover" | "boxes"): Promise<Response> {
  const path = kind === "cover" ? coverOf(l) : null, some = l.page.rows.slice(0, l.page.rows.length > ROWS + 1 ? ROWS : ROWS + 1);
  const [photo, small, letters] = await Promise.all([path ? listPhotoAs(path, W, H) : null,
    kind === "boxes" ? Promise.all(some.map((r) => (l.photos?.[r.id]?.[0] ? listPhotoAs(l.photos[r.id][0], 150, 150, true) : null))) : [], fonts()]);
  const [mid, deep] = COLOURS[listLook(l.category, l).hue], n = l.page.total, long = l.name.length, left = n - some.length;
  const title = <div style={{ display: "block", lineClamp: 4, fontFamily: "Funnel", fontSize: long > 44 ? 88 : long > 24 ? 112 : 144, lineHeight: 1, letterSpacing: "-0.03em" }}>{l.name}</div>;
  const link = <div style={{ display: "flex", alignSelf: "flex-start", marginTop: 48, padding: "34px 52px", border: "5px dashed rgba(255,255,255,.75)", borderRadius: 34, fontSize: 40, fontWeight: 600 }}>Put your link here</div>;
  const logo = <div style={{ display: "flex", fontFamily: "Funnel", fontSize: 58, letterSpacing: "-0.03em" }}>{APP_NAME.toLowerCase()}</div>;
  const paid = l.paid && <div style={{ display: "flex", marginBottom: 20, fontSize: 34, opacity: 0.85, transform: "skewX(-10deg)" }}>{SPONSORED}</div>;
  const png = new ImageResponse(
    <div style={{ display: "flex", position: "relative", width: "100%", height: "100%", fontFamily: "Geist", color: "#fff", backgroundImage: kind === "cover" ? `linear-gradient(160deg, ${mid}, ${deep})` : "linear-gradient(160deg, #3D2C94, #120E26)" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo && <img src={photo} alt="" width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }} />}
      {photo && <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width: W, height: H, backgroundImage: "linear-gradient(180deg, rgba(10,6,28,.62), rgba(10,6,28,0) 42%, rgba(10,6,28,0) 52%, rgba(10,6,28,.84))" }} />}
      {/* The top and bottom of a story are covered by the app that shows it. */}
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", padding: "250px 80px 220px" }}>
        {kind === "cover" ? (
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", height: "100%", width: "100%" }}>
            <div style={{ display: "flex", flexDirection: "column" }}>{paid}<div style={{ display: "flex", marginBottom: 16, fontSize: 46 }}>My list</div>{title}</div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", flexDirection: "column", fontFamily: "Funnel", fontSize: 82, lineHeight: 1.1, letterSpacing: "-0.02em" }}><span>{`How many of the ${n.toLocaleString("en")}`}</span><span>{ask(countWord(l.category, l.word))}</span></div>
              {link}<div style={{ display: "flex", marginTop: 70 }}>{logo}</div>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", height: "100%", width: "100%" }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              {paid}{title}
              <div style={{ display: "flex", flexDirection: "column", marginTop: 56 }}>
                {some.map((r, i) => (
                  <div key={r.id} style={{ display: "flex", alignItems: "center", height: 122 }}>
                    <div style={{ display: "flex", width: 72, height: 72, border: "7px solid rgba(255,255,255,.85)", borderRadius: 22, marginRight: 36 }} />
                    <div style={{ display: "block", lineClamp: 1, flex: 1, fontSize: 52, fontWeight: 600 }}>{r.name}</div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {small[i] && <img src={small[i]!} alt="" width={104} height={104} style={{ borderRadius: 26, marginLeft: 24 }} />}
                  </div>
                ))}
                {left > 0 && <div style={{ display: "flex", marginTop: 14, fontSize: 44, color: "rgba(255,255,255,.8)" }}>{`and ${left.toLocaleString("en")} more`}</div>}
              </div>
              {link}
            </div>
            {logo}
          </div>
        )}
      </div>
    </div>,
    { width: W, height: H, fonts: letters },
  );
  const jpg = await sharp(Buffer.from(await png.arrayBuffer())).jpeg({ quality: 86 }).toBuffer();
  return new Response(new Uint8Array(jpg), { headers: { "content-type": "image/jpeg", "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
}
