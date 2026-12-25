import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { CategoryIcon } from "@/components/icon";
import { countWord, listLook, type Hue } from "@/lib/categories";
import { getProfile, getShownProfile, type ProfileList } from "@/lib/profile";
import { pinned } from "@/lib/profile-layout";
import { showsTotal } from "@/lib/total";
import { APP_NAME } from "@/lib/site";

// A picture can't read the tokens in globals.css, so the middle and deep colours of the light look stand here.
const COLOURS: Record<Hue, [mid: string, deep: string]> = {
  cycling: ["#E2A526", "#875B06"], lego: ["#E88B4E", "#9F450A"], burger: ["#E79A45", "#96501B"], cars: ["#5FB4BE", "#196B75"],
  travel: ["#7FA9E6", "#2E62B0"], nature: ["#64B587", "#2F7350"], motor: ["#E2776F", "#AD3B34"], football: ["#93B95C", "#4D6B26"],
  food: ["#E29A62", "#96501B"], music: ["#CC79A6", "#93426E"], film: ["#DE7F92", "#A93550"], book: ["#B79B70", "#6F5630"],
  art: ["#8796AF", "#47587A"], any: ["#A3A7B5", "#535766"],
};
const W = 1080, H = 1350, INK = "#17181C", MUT = "#5F616A";
const n = (v: number) => v.toLocaleString("en");
const font = (file: string) => readFile(join(process.cwd(), "src/assets/fonts", file));

/** The photo inside the picture itself. When it doesn't load, the letter stands there. */
async function inline(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!r.ok || !r.headers.get("content-type")?.startsWith("image/jpeg")) return null;
    return `data:image/jpeg;base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
  } catch { return null; }
}

function Pin({ list, done, size }: { list: ProfileList; done: boolean; size: number }) {
  const c = listLook(list.categoryKey, list.look);
  const [mid, deep] = COLOURS[c.hue];
  const r = size / 2 - 9, round = 2 * Math.PI * r, p = list.total ? Math.min(list.done / list.total, 1) : 0;
  const goal = showsTotal(list, list.rule);
  const side = size * 0.76, icon = Math.round(size * 0.42);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 220, marginBottom: 36 }}>
      <div style={{ display: "flex", position: "relative", width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        {done
          ? <div style={{ display: "flex", position: "absolute", left: (size - side) / 2, top: (size - side) / 2, width: side, height: side, borderRadius: side * 0.32, transform: "rotate(45deg)", backgroundImage: `linear-gradient(135deg, ${mid}, ${deep})` }} />
          : (
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ position: "absolute", left: 0, top: 0 }}>
              <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={goal ? "#E1E1E8" : "#A9AAB3"} strokeWidth={goal ? 10 : 2.5} />
              {goal && p > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={mid} strokeWidth={10} strokeLinecap="round"
                strokeDasharray={`${round * p} ${round}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
            </svg>
          )}
        <div style={{ display: "flex", color: done ? "#fff" : deep }}><CategoryIcon name={c.icon} size={icon} weight={done ? "fill" : "duotone"} /></div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", marginTop: 14, width: 210, fontSize: 27, lineHeight: 1.2, fontWeight: 600 }}>
        <div style={{ display: "block", lineClamp: 2, textAlign: "center" }}>{list.name}</div>
      </div>
      <div style={{ display: "flex", marginTop: 4, fontSize: 25, color: MUT }}>{done ? `All ${n(list.total)}` : !list.total ? `${n(list.done)} so far` : goal ? `${n(list.done)} of ${n(list.total)}` : `${n(list.done)} ${countWord(list.categoryKey, list.word)}`}</div>
    </div>
  );
}

/** A profile as a picture to share: photo, name, counts and pins, as its page shows them to others. A closed profile
 *  has no such page, so there its owner gets their own counts. */
export async function GET(_: Request, { params }: RouteContext<"/u/[username]/picture">) {
  const { username } = await params;
  const p = await getShownProfile(username).then((x) => x ?? getProfile(username)).catch(() => null);
  if (!p) return new Response("Not found", { status: 404 });
  const photo = await inline(p.photo);
  const pins = pinned(p.lists, [], p.layout.pins).flatMap(({ list, done }) => (list ? [{ l: list, done }] : []));
  const [display, regular, bold] = await Promise.all([font("FunnelDisplay-SemiBold.ttf"), font("Geist-Regular.ttf"), font("Geist-SemiBold.ttf")]);
  const counts = [[p.things, p.things === 1 ? "thing" : "things"], [p.listCount, p.listCount === 1 ? "list" : "lists"]] as const;
  const few = pins.length <= 4;
  return new ImageResponse(
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between", width: "100%", height: "100%", padding: "84px 60px 64px",
      fontFamily: "Geist", color: INK, backgroundColor: "#F4F4F6",
      backgroundImage: "radial-gradient(circle at 88% 0%, #CFC3FF 0%, rgba(207,195,255,0) 48%), radial-gradient(circle at 6% 0%, #F8DDF1 0%, rgba(248,221,241,0) 42%)",
    }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        {photo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={photo} alt="" width={210} height={210} style={{ borderRadius: 105, border: "8px solid #fff", objectFit: "cover" }} />
          : <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 210, height: 210, borderRadius: 105, border: "8px solid #fff", backgroundColor: "#5B45F5", color: "#fff", fontSize: 84, fontWeight: 600 }}>{[...p.name][0]?.toUpperCase()}</div>}
        <div style={{ display: "block", lineClamp: 2, marginTop: 30, maxWidth: 900, textAlign: "center", fontFamily: "Funnel", fontSize: p.name.length > 18 ? 68 : 96, letterSpacing: "-0.03em", lineHeight: 1.05 }}>{p.name}</div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 38, color: MUT }}>
          {counts.map(([v, word], i) => (
            <div key={word} style={{ display: "flex", marginLeft: i ? 44 : 0 }}><span style={{ color: INK, fontWeight: 600, marginRight: 10 }}>{n(v)}</span>{word}</div>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", width: 940 }}>
        {pins.map(({ l, done }) => <Pin key={l.id} list={l} done={done} size={few ? 176 : 156} />)}
      </div>
      <div style={{ display: "flex", fontFamily: "Funnel", fontSize: 46, letterSpacing: "-0.03em", color: "#5B45F5" }}>{APP_NAME.toLowerCase()}</div>
    </div>,
    {
      width: W, height: H, headers: { "cache-control": "private, no-store", "x-robots-tag": "noindex" },
      fonts: [
        { name: "Funnel", data: display, weight: 600, style: "normal" },
        { name: "Geist", data: regular, weight: 400, style: "normal" },
        { name: "Geist", data: bold, weight: 600, style: "normal" },
      ],
    },
  );
}
