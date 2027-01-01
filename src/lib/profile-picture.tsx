import "server-only";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { CategoryIcon } from "@/components/icon";
import { STAMP } from "@/components/profile/pins";
import { countWord, listLook } from "@/lib/categories";
import type { PinnedFact } from "@/lib/list-facts";
import { COLOURS, fonts, inline } from "@/lib/picture";
import type { Profile, ProfileList } from "@/lib/profile";
import type { Pinned } from "@/lib/profile-layout";
import { APP_NAME } from "@/lib/site";
import { showsTotal } from "@/lib/total";

type Look = "dark" | "light";
const INKS = {
  dark: { ink: "#fff", mut: "rgba(255,255,255,.7)", track: "rgba(255,255,255,.16)", thin: "rgba(255,255,255,.45)", back: "#120E26", glow: "radial-gradient(circle at 82% 0%, #4B3BB5 0%, rgba(75,59,181,0) 52%)" },
  light: { ink: "#1C1638", mut: "#625D78", track: "#E1E1E8", thin: "#A9AAB3", back: "#F4F4F6", glow: "radial-gradient(circle at 82% 0%, #CFC3FF 0%, rgba(207,195,255,0) 52%)" },
};
const n = (v: number) => v.toLocaleString("en");

function ListFace({ list, done, size, look }: { list: ProfileList; done: boolean; size: number; look: Look }) {
  const c = listLook(list.categoryKey, list.look), [mid, deep] = COLOURS[c.hue], ink = INKS[look], goal = showsTotal(list, list.rule);
  const r = size / 2 - size * 0.05, round = 2 * Math.PI * r, p = list.total ? Math.min(list.done / list.total, 1) : 0, side = size * 0.76, thick = size * 0.065;
  return (
    <div style={{ display: "flex", position: "relative", width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {done ? <div style={{ display: "flex", position: "absolute", left: (size - side) / 2, top: (size - side) / 2, width: side, height: side, borderRadius: side * 0.32, transform: "rotate(45deg)", backgroundImage: `linear-gradient(135deg, ${mid}, ${deep})` }} /> : (
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: "absolute", left: 0, top: 0 }}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={goal ? ink.track : ink.thin} strokeWidth={goal ? thick : size * 0.016} />
          {goal && p > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={mid} strokeWidth={thick} strokeLinecap="round" strokeDasharray={`${round * p} ${round}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
        </svg>
      )}
      <div style={{ display: "flex", color: done ? "#fff" : look === "dark" ? mid : deep }}><CategoryIcon name={c.icon} size={Math.round(size * 0.42)} weight={done ? "fill" : "duotone"} /></div>
      {done && list.year && <div style={{ display: "flex", position: "absolute", left: 0, bottom: -size * 0.03, width: size, justifyContent: "center" }}><div style={{ display: "flex", padding: `${size * 0.03}px ${size * 0.08}px`, borderRadius: size, backgroundColor: ink.ink, color: ink.back, fontSize: size * 0.14, fontWeight: 600, lineHeight: 1.1 }}>{String(list.year)}</div></div>}
    </div>
  );
}

/** The colour with a lot of white in it: the paper of a stamp. */
const paper = (hex: string) => `rgb(${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * 0.22)).join(",")})`;

/** A stat is a stamp here too, see `Stamp` in pins.tsx. */
function StampFace({ fact: f, size }: { fact: PinnedFact; size: number }) {
  const c = listLook(f.list.categoryKey, f.list.look), [mid, deep] = COLOURS[c.hue], k = size / 72;
  const [, value, unit] = /^(.*\d) (km|m)$/.exec(f.value) ?? [null, f.value, null];
  return (
    <div style={{ display: "flex", position: "relative", width: 80 * k, height: size, alignItems: "center", justifyContent: "center" }}>
      <svg width={80 * k} height={size} viewBox="0 0 80 72" style={{ position: "absolute", left: 0, top: 0 }}><path d={STAMP} fill={mid} /></svg>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: 66 * k, height: 58 * k, borderRadius: 3 * k, backgroundColor: paper(mid), color: deep }}>
        <CategoryIcon name={c.icon} size={Math.round((unit ? 15 : 18) * k)} weight="fill" />
        <div style={{ display: "flex", marginTop: 3 * k, fontFamily: "Funnel", lineHeight: 1, letterSpacing: "-0.03em", fontSize: k * (value.length > 8 ? 13 : value.length > 5 ? 17 : value.length > 3 ? 21 : 27) }}>{value}</div>
        {unit && <div style={{ display: "flex", marginTop: 2 * k, fontSize: 11 * k, lineHeight: 1 }}>{unit}</div>}
      </div>
    </div>
  );
}

function Pin({ pin: p, size, look }: { pin: Pinned; size: number; look: Look }) {
  const l = p.list, ink = INKS[look], label = l ? l.name : p.fact.label.charAt(0).toUpperCase() + p.fact.label.slice(1);
  const sub = !l ? p.fact.list.name : p.done && l.done >= l.total ? `All ${n(l.total)}` : !l.total ? `${n(l.done)} so far` : showsTotal(l, l.rule) ? `${n(l.done)} of ${n(l.total)}` : `${n(l.done)} ${countWord(l.categoryKey, l.word)}`;
  const line = (text: string, lines: number, style: object) => <div style={{ display: "flex", justifyContent: "center", width: size * 1.5, ...style }}><div style={{ display: "block", lineClamp: lines, textAlign: "center" }}>{text}</div></div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: size * 1.6 }}>
      {l ? <ListFace list={l} done={p.done} size={size} look={look} /> : <StampFace fact={p.fact} size={size} />}
      {line(label, 2, { marginTop: size * 0.09, fontSize: size * 0.165, lineHeight: 1.2, fontWeight: 600 })}
      {line(sub, 1, { marginTop: size * 0.03, fontSize: size * 0.15, lineHeight: 1.25, color: ink.mut })}
    </div>
  );
}

function Face({ p, photo, size }: { p: Profile; photo: string | null; size: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return photo ? <img src={photo} alt="" width={size} height={size} style={{ borderRadius: size / 2, objectFit: "cover" }} />
    : <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: size, height: size, borderRadius: size / 2, backgroundColor: "#5B45F5", color: "#fff", fontSize: size * 0.4, fontWeight: 600 }}>{[...p.name][0]?.toUpperCase()}</div>;
}

/** As a jpeg: a chat leaves out a picture that is too heavy. */
async function send(picture: ImageResponse, cache: string) {
  const jpg = await sharp(Buffer.from(await picture.arrayBuffer())).jpeg({ quality: 88 }).toBuffer();
  return new Response(new Uint8Array(jpg), { headers: { "content-type": "image/jpeg", "cache-control": cache, "x-robots-tag": "noindex" } });
}

/** A profile for a story: photo, name, counts and the first four pins, dark or light (Alex, 28 Dec 2026). */
export async function profileStory(p: Profile, pins: Pinned[], look: Look): Promise<Response> {
  const ink = INKS[look], [photo, letters] = await Promise.all([inline(p.photo), fonts()]), four = pins.slice(0, 4);
  const counts = `${n(p.things)} ${p.things === 1 ? "thing" : "things"}, ${n(p.listCount)} ${p.listCount === 1 ? "list" : "lists"}`;
  const rows = [four.slice(0, 2), four.slice(2)].filter((r) => r.length);
  return send(new ImageResponse(
    // The top and bottom of a story are covered by the app that shows it.
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%", height: "100%", padding: "210px 60px 190px", fontFamily: "Geist", color: ink.ink, backgroundColor: ink.back, backgroundImage: ink.glow }}>
      <Face p={p} photo={photo} size={260} />
      <div style={{ display: "block", lineClamp: 2, marginTop: 40, maxWidth: 940, textAlign: "center", fontFamily: "Funnel", fontSize: p.name.length > 18 ? 78 : 104, letterSpacing: "-0.03em", lineHeight: 1.05 }}>{p.name}</div>
      <div style={{ display: "flex", marginTop: 20, fontSize: 42, color: ink.mut }}>{counts}</div>
      <div style={{ display: "flex", flex: 1, flexDirection: "column", justifyContent: "center" }}>
        {rows.map((r, i) => <div key={i} style={{ display: "flex", justifyContent: "center", marginTop: i ? 56 : 0 }}>{r.map((x, j) => <div key={x.key} style={{ display: "flex", marginLeft: j ? 56 : 0 }}><Pin pin={x} size={232} look={look} /></div>)}</div>)}
      </div>
      <div style={{ display: "flex", fontFamily: "Funnel", fontSize: 68, letterSpacing: "-0.03em" }}>{APP_NAME.toLowerCase()}</div>
    </div>,
    { width: 1080, height: 1920, fonts: letters },
  ), "private, no-store");
}

/** What a chat shows with the link to a profile: photo, name and the first three pins, only what everybody may see. */
export async function profileCard(p: Profile, pins: Pinned[]): Promise<Response> {
  const [photo, letters] = await Promise.all([inline(p.photo), fonts()]), three = pins.slice(0, 3);
  return send(new ImageResponse(
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", padding: "56px 64px 52px", fontFamily: "Geist", color: "#fff", backgroundColor: "#1B1440", backgroundImage: "radial-gradient(circle at 92% 0%, #5B45F5 0%, rgba(91,69,245,0) 62%)" }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <Face p={p} photo={photo} size={three.length ? 124 : 200} />
        <div style={{ display: "block", lineClamp: 2, marginLeft: 36, maxWidth: 840, fontFamily: "Funnel", fontSize: p.name.length > 18 ? 66 : 88, letterSpacing: "-0.03em", lineHeight: 1.05 }}>{p.name}</div>
      </div>
      {three.length ? <div style={{ display: "flex", marginLeft: -40 }}>{three.map((x) => <div key={x.key} style={{ display: "flex", marginRight: 30 }}><Pin pin={x} size={206} look="dark" /></div>)}</div>
        : <div style={{ display: "flex", fontFamily: "Funnel", fontSize: 54, letterSpacing: "-0.03em" }}>{APP_NAME.toLowerCase()}</div>}
    </div>,
    { width: 1200, height: 630, fonts: letters },
  ), "public, max-age=600");
}
