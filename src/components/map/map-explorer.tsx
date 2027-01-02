"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowsIn, ArrowsOut, CornersOut, Minus, Plus, X } from "@phosphor-icons/react";
import { CategoryTile } from "@/components/icon";
import { Tick } from "@/components/tick";
import { category } from "@/lib/categories";
import { placeOnMap } from "@/lib/place-line";
import { askList } from "@/lib/shelf/from-browser";
import { isComputer, onRow, openRow } from "@/lib/row-open";
import { createClient } from "@/lib/supabase/client";
import type { Via } from "@/lib/data";
import type { OwnPoint } from "@/lib/points";
import type { Way } from "@/lib/ways";
import type { Engine, Hit, Long, MapPoint, View } from "@/components/map/engine";

export type MapThing = {
  id: string; name: string; slug: string; type: string; year: number | null; place: string | null;
  done: boolean; logged: boolean; rating: number | null; via: Via | null; /** When it stands on no single list. */ way?: Way | null;
};

const BUTTON = "inline-flex size-11 items-center justify-center text-ink hover:bg-bg disabled:opacity-40";
const GROUP = "flex flex-col overflow-hidden rounded-tabs border border-cl bg-card shadow-sm";

const NONE: MapPoint[] = [];

/**
 * The map of the page that was left last. Such a page stays in the browser for a while, hidden, and building its map again
 * takes a phone up to a second in which nothing moves; so that one map stays too, for five minutes.
 */
let parked: { engine: Engine; until: ReturnType<typeof setTimeout> } | null = null;
function drop() { if (!parked) return; clearTimeout(parked.until); parked.engine.destroy(); parked = null; }
function park(engine: Engine, box: Element) {
  drop();
  const mine = { engine, until: setTimeout(() => { if (parked === mine) drop(); }, 300_000) };
  parked = mine;
  // Not hidden but gone for good.
  setTimeout(() => { if (parked === mine && !box.isConnected) drop(); });
}
/** Whether the map is still there. */
function unpark(engine: Engine) { if (parked?.engine !== engine) return false; clearTimeout(parked.until); parked = null; return true; }

/**
 * A map you can move, zoom and tap. `children` is the still drawing that comes with the page: it shows until the
 * map is ready, and stays when the map can't load (no WebGL, no connection, someone saving data).
 */
export function MapExplorer({ listId, part, fact, rev, shapes, bounds, all, label, className, way = null, saw = null, own = null, given = null, hearts = null, roam = false, filed = false, children }: {
  /** Empty when the things are given. */ listId: string; part: string | null; fact: string | null;
  /** Changes when a tick changes, so the dots are read again. */
  rev: number;
  shapes: boolean; bounds: [number, number, number, number]; /** Everything on it, when it opens on what you logged. */ all?: [number, number, number, number]; label: string; className: string; /** What somebody tracks on this list, when it isn’t the ordinary tick. */ way?: Way | null; /** What a tick says they saw. */ saw?: string | null;
  /** What is yours on a list of more than 4,000 places, when the page knows. Then the map asks nothing until you are close. */ own?: OwnPoint[] | null;
  /** Things that are on no single list, such as what a search found. */ given?: { points: MapPoint[]; things: MapThing[] } | null;
  /** Saved for later, when the page knows it. Otherwise the map asks for yours. */ hearts?: string[] | null;
  /** The map in Explore: it goes from one list to the next, as close as its places allow. */
  roam?: boolean;
  /** Its things are mostly in files, see askList(). */ filed?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null), canvas = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const place = useRef(() => {});
  const view = useRef<View | null>(null), whole = useRef(false), call = useRef(0);
  const [ready, setReady] = useState(false);
  const [big, setBig] = useState(false);
  const [moved, setMoved] = useState(false), /** The whole list, on a map that opened on what you logged. */ [wide, setWide] = useState(false);
  const toWide = big && !!all && !wide;
  const [tiles, setTiles] = useState(false);
  const [hit, setHit] = useState<Hit | null>(null), /** The row that stands open in the list beside it. */ [at, setAt] = useState<{ id: string; name: string; lng: number; lat: number } | null>(null), shut = useRef<(() => void) | null>(null), sign = useRef<HTMLSpanElement>(null);
  const [things, setThings] = useState<MapThing[] | null>(null);
  const [failed, setFailed] = useState(false);

  /** After another list the map goes to its places, whichever question about it is answered first. */
  const go = useRef(false);
  const show = (points: MapPoint[], all: boolean, l: Long | null = null) => {
    engine.current?.setPoints(points, all, l);
    if (go.current) { go.current = false; engine.current?.fit(); setMoved(false); }
  };

  /** A list of more than 4,000 places: what is yours, and the last view that was read. */
  const long = useRef<(Long & { of: string }) | null>(null), last = useRef<{ west: number; south: number; east: number; north: number; points: MapPoint[] } | null>(null);
  const mineOnly = useCallback(async (): Promise<{ whole: boolean; points: MapPoint[] }> => {
    if (own) return { whole: false, points: own.map(([, , lng, lat, id]) => [lng, lat, 1, 1, id, null]) };
    return await askList(filed, "my_list_map", { p_list_id: Number(listId), p_part: part ? Number(part) : null, ...(fact ? { p_fact: fact } : {}) }) as { whole: boolean; points: MapPoint[] };
  }, [own, listId, part, fact, filed]);

  /**
   * Reads what the map needs. A list of up to 4,000 places comes whole, so moving around asks nothing more. Of a longer one
   * your own come once; the others only close by, and a little more than is in view, so a small move asks nothing either.
   */
  const read = useCallback(async (v: View, again = false) => {
    const mine = ++call.current, of = `${listId}-${part ?? ""}-${fact ?? ""}`;
    if (given) { whole.current = true; long.current = null; show(given.points, true); return; }
    if (again || long.current?.of !== of) {
      const d = await mineOnly();
      if (mine !== call.current) return;
      whole.current = d.whole;
      if (long.current?.of !== of) last.current = null;
      long.current = d.whole ? null : { of, own: d.points, haze: long.current?.of === of ? long.current.haze : [] };
      if (d.whole) { show(d.points, true); return; }
    }
    const l = long.current!, yours = new Set(l.own.map((p) => p[4]));
    const draw = (points: MapPoint[]) => show(points.filter((p) => !yours.has(p[4])), false, l);
    const { NEAR } = await import("@/components/map/engine");
    if (mine !== call.current) return;
    if (v.zoom < NEAR) {
      draw([]);
      if (l.own.length || l.haze.length) return;
      const all = await fetch(`/haze?${new URLSearchParams({ list: listId, ...(part ? { part } : {}), ...(fact ? { fact } : {}) })}`).then((r) => (r.ok ? r.json() as Promise<Long["haze"]> : []));
      if (long.current !== l) return;
      l.haze = all;
      if (mine === call.current) draw([]);
      return;
    }
    const read = last.current;
    if (read && v.west >= read.west && v.east <= read.east && v.south >= read.south && v.north <= read.north) { draw(read.points); return; }
    const mx = (v.east - v.west) * 0.25, my = (v.north - v.south) * 0.25, box = { west: v.west - mx, south: v.south - my, east: v.east + mx, north: v.north + my };
    const data = await askList(filed, "list_map_view", {
      p_list_id: Number(listId), p_part: part ? Number(part) : null, ...(fact ? { p_fact: fact } : {}),
      p_west: box.west, p_south: box.south, p_east: box.east, p_north: box.north,
      // Too many to tell apart: then they wait until you are closer.
      p_most: Math.round(Math.max(300, Math.min(1500, v.area / 700))),
    });
    if (mine !== call.current) return;
    const points = (data as [number, number, string][] | null)?.map(([lng, lat, id]): MapPoint => [lng, lat, 0, 1, id, null]);
    last.current = points ? { ...box, points } : null;
    draw(points ?? []);
  }, [listId, part, fact, given, mineOnly, filed]);
  // What the map asks for while it moves is about the list of now.
  const reader = useRef(read);
  useEffect(() => { reader.current = read; }, [read]);

  // What you saved for later has a heart. Only your own, and never more than the first thousand.
  const saved = useRef(new Set<string>(hearts)), told = hearts?.join();
  useEffect(() => {
    let on = true;
    let far = NONE;
    const draw = () => engine.current?.setHearts([...saved.current], far);
    /** A long list holds no places from far, so there it asks where the saved ones are. */
    const find = async () => {
      if (!own || part || fact || !saved.current.size) return;
      const { data } = await createClient().from("list_members").select("entity_id, lng, lat").eq("list_id", Number(listId))
        .in("entity_id", [...saved.current].slice(0, 300).map(Number)).eq("excluded", false).not("lat", "is", null);
      if (!on || !data) return;
      far = data.map((m): MapPoint => [Number(m.lng), Number(m.lat), 0, 1, String(m.entity_id), null]);
      draw();
    };
    const change = (e: Event) => {
      const { id, on: now } = (e as CustomEvent<{ id: string; on: boolean }>).detail;
      if (now) saved.current.add(id); else saved.current.delete(id);
      draw();
      if (now) void find();
    };
    window.addEventListener("pp-later", change);
    if (told !== undefined) { saved.current = new Set(told ? told.split(",") : []); draw(); }
    else if (ready) void (async () => {
      const db = createClient(), me = (await db.auth.getSession()).data.session?.user.id;
      if (!me) return;
      const { data } = await db.from("logs").select("entity_id").eq("user_id", me).eq("status", "wishlisted").limit(1000);
      if (!on || !data) return;
      saved.current = new Set(data.map((l) => String(l.entity_id)));
      draw();
      void find();
    })();
    return () => { on = false; window.removeEventListener("pp-later", change); };
  }, [ready, told, rev, own, listId, part, fact]);

  // Loads the map once it is on screen and the page itself has settled.
  useEffect(() => {
    const el = box.current;
    if (!el || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    let off = false, idle: number | undefined, up = false;
    const watch = new IntersectionObserver((es) => {
      if (!es.some((x) => x.isIntersecting)) return;
      watch.disconnect();
      if ("requestIdleCallback" in window) idle = requestIdleCallback(() => void start(), { timeout: 1500 });
      else setTimeout(() => void start(), 300);
    });
    const leave = () => {
      off = true; watch.disconnect();
      if (idle !== undefined) cancelIdleCallback(idle);
      const e = engine.current;
      if (!e) return;
      if (up) park(e, el); else { e.destroy(); engine.current = null; }
    };
    if (engine.current) {
      // Back on this page: its map is still there, as it was left.
      if (unpark(engine.current)) { up = true; return leave; }
      // It had to make room meanwhile: the drawing stands in for it until there is a new one.
      engine.current = null; view.current = null; long.current = null; last.current = null; whole.current = false;
      setReady(false); setHit(null); setMoved(false); setTiles(false);
    }
    const start = async () => {
      try {
        const { createMap } = await import("@/components/map/engine");
        if (off || !canvas.current) return;
        let first = true;
        const e = await createMap(canvas.current, {
          bounds, shapes, label, twoFingers: matchMedia("(pointer: coarse)").matches,
          close: roam,
          onMove: () => place.current(),
          onView: (v) => {
            view.current = v;
            if (first) { first = false; return; }
            setMoved(!v.home);
            if (!whole.current) reader.current(v).catch(() => {});
          },
          onHit: (h, empty) => {
            if (empty) shut.current?.();
            // Beside the list its row opens, so nothing covers the map. On the large map, or when that row isn't there, a small card tells.
            if (h?.ids.length === 1 && listId && isComputer() && !box.current?.matches(":modal") && openRow(listId, h.ids[0])) setHit(null); else setHit(h);
          },
          onTiles: () => setTiles(true),
        });
        if (off) { e.destroy(); return; }
        engine.current = e;
        await e.ready;
        if (off || !view.current) return;
        await reader.current(view.current);
        if (off) return;
        if (whole.current || roam) e.fit(true);
        up = true;
        setReady(true);
      } catch (err) {
        // The still drawing stays.
        console.warn("Map:", err);
        engine.current?.destroy();
        engine.current = null;
      }
    };
    watch.observe(el);
    return leave;
    // The list and part are in this component's key; the rest describes the same list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The next list in Explore, on the same map.
  const seen = useRef(rev), about = `${listId}-${part ?? ""}-${fact ?? ""}-${given ? given.things.map((t) => t.id).join() : ""}`, showing = useRef(about);
  useEffect(() => {
    if (showing.current === about || !ready || !engine.current || !view.current) return;
    showing.current = about;
    // Its count differs too, which is no reason to ask twice.
    seen.current = rev;
    setHit(null);
    engine.current.setList({ bounds, shapes });
    whole.current = false;
    go.current = true;
    read(view.current).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [about, ready, read]);

  useEffect(() => {
    if (seen.current === rev) return;
    seen.current = rev;
    if (engine.current && view.current) read(view.current, true).catch(() => {});
  }, [rev, read]);

  useEffect(() => (listId ? onRow((row) => {
    const e = engine.current, spot = row?.listId === listId ? e?.spotOf(row.id) : null;
    shut.current = row?.listId === listId ? row!.close : null;
    setAt(row && spot ? { id: row.id, name: row.name, lng: spot[0], lat: spot[1] } : null);
    if (spot) { setHit(null); e!.see(...spot); }
  }) : undefined), [listId]);

  // The pop-up: what was tapped, read when it is tapped.
  useEffect(() => { engine.current?.setPicked(hit?.ids ?? (at ? [at.id] : [])); }, [hit, at]);
  useEffect(() => {
    if (!hit) return;
    let on = true;
    (given ? Promise.resolve(given.things.filter((t) => hit.ids.includes(t.id))) : askList(filed, "my_list_things", { p_list_id: Number(listId), p_ids: hit.ids.map(Number) })).then((data) => {
      if (on) setThings((data as MapThing[]).map((t) => ({ ...t, place: placeOnMap(t.type, t.place) })));
    }, () => { if (on) setFailed(true); });
    return () => { on = false; setThings(null); setFailed(false); };
  }, [hit, listId, given, filed]);

  // Kept beside its place while the map moves: above it, or below when there is no room.
  useLayoutEffect(() => {
    place.current = () => {
      const c = card.current, b = canvas.current, s = sign.current;
      if (s && at && engine.current) {
        const p = engine.current.project(at.lng, at.lat);
        // Whole at the edge of the map too, or its cross is out of reach. Away from the map it goes along with its place.
        const half = s.offsetWidth / 2, wide = canvas.current?.clientWidth ?? 0, x = p.x < 0 || p.x > wide ? p.x : Math.max(half + 8, Math.min(wide - half - 8, p.x));
        s.style.transform = `translate(${Math.round(x - half)}px, ${Math.round(p.y + (shapes ? 0 : 16))}px)`;
      }
      if (!c || !b || !hit || !engine.current) return;
      const p = engine.current.project(hit.lng, hit.lat), gap = shapes ? 8 : 16;
      const w = c.offsetWidth, h = c.offsetHeight;
      const x = Math.max(8, Math.min(b.clientWidth - w - 8, p.x - w / 2));
      const y = p.y - gap - h >= 8 ? p.y - gap - h : Math.min(p.y + gap, b.clientHeight - h - 8);
      c.style.transform = `translate(${Math.round(x)}px, ${Math.round(Math.max(8, y))}px)`;
      // Leaves with its place.
      c.style.visibility = p.x < 0 || p.y < 0 || p.x > b.clientWidth || p.y > b.clientHeight ? "hidden" : "visible";
    };
    place.current();
  });

  // Full screen is the same box opened as a dialog, so the map keeps its place and Escape closes it.
  const grow = (on: boolean) => {
    const el = box.current;
    if (!el) return;
    el.close();
    if (on) el.showModal(); else el.show();
    setBig(on);
    engine.current?.setTwoFingers(!on && matchMedia("(pointer: coarse)").matches);
    engine.current?.resize();
  };
  useEffect(() => {
    document.documentElement.style.overflow = big ? "hidden" : "";
    const el = box.current;
    return () => {
      document.documentElement.style.overflow = "";
      // A link on the large map led to another page: small again, because on a hidden page it would block every tap (see Panel).
      if (big) setTimeout(() => { if (el?.isConnected && el.matches(":modal") && !el.getClientRects().length) { el.close(); el.show(); setBig(false); } });
    };
  }, [big]);
  // Large and on the browser's top layer always go together, also on a page that comes back: else the list shows through the map.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el?.isConnected || el.matches(":modal") === big) return;
    el.close();
    if (big) el.showModal(); else el.show();
  });

  const small = `relative m-0 block w-full max-w-none overflow-hidden border-edge bg-[var(--sea)] p-0 text-ink rounded-map border ${className}`;
  return (
    <dialog ref={box} open data-map data-small={small} role={big ? "dialog" : "group"} aria-label={`Map of ${label}`}
      onCancel={(e) => { if (e.target !== box.current) return; e.preventDefault(); if (hit) setHit(null); else grow(false); }}
      onKeyDown={(e) => { if (e.key === "Escape" && !big && hit) setHit(null); }}
      className={big
        // The layer is for a phone that takes it off the top layer by itself (Alex saw that, 29 Dec 2026).
        ? "fixed inset-0 z-50 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-[var(--sea)] p-0 text-ink"
        : small}>
      <div className={`absolute inset-0 ${ready ? "invisible" : ""}`}>{children}</div>
      <div ref={canvas} className={`absolute! inset-0 transition-opacity duration-300 ${ready ? "" : "pointer-events-none opacity-0"}`} />
      {ready && (
        <>
          <div className={`absolute right-2.5 flex flex-col gap-2 ${big ? "top-[max(10px,env(safe-area-inset-top))]" : "top-2.5"}`}>
            <div className={GROUP}>
              <button type="button" className={BUTTON} onClick={() => grow(!big)} aria-label={big ? "Close the large map" : "Open the map large"}>
                {big ? <ArrowsIn size={20} aria-hidden /> : <ArrowsOut size={20} aria-hidden />}
              </button>
            </div>
          </div>
          {(moved || (big && all)) && (
            <div className={`absolute left-2.5 ${big ? "top-[max(10px,env(safe-area-inset-top))]" : "top-2.5"} ${GROUP}`}>
              <button type="button" className={BUTTON} onClick={() => { setHit(null); setWide(toWide); if (toWide) engine.current?.show(all); else engine.current?.fit(); }} aria-label={(!all && !own?.length) || toWide ? "Show the whole list on the map" : "Back to how it opened"}>
                <CornersOut size={20} aria-hidden />
              </button>
            </div>
          )}
          <div className={`absolute right-2.5 ${big ? "bottom-[max(28px,env(safe-area-inset-bottom))]" : "bottom-2.5 max-desk:hidden desk:[[data-split]_&]:bottom-6"} ${GROUP}`}>
            <button type="button" className={`${BUTTON} border-b border-line`} onClick={() => engine.current?.zoom(1)} aria-label="Zoom in"><Plus size={20} aria-hidden /></button>
            <button type="button" className={BUTTON} onClick={() => engine.current?.zoom(-1)} aria-label="Zoom out"><Minus size={20} aria-hidden /></button>
          </div>
          {tiles && (
            <p className="absolute bottom-0 left-0 desk:[[data-split]_&]:bottom-2.5 rounded-tr-lg bg-card/80 px-2 py-0.5 text-[10px] text-mut">
              <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a>{" "}
              <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a>{" "}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
            </p>
          )}
          {at && !hit && (
            <span ref={sign} className="pointer-events-none absolute left-0 top-0 flex max-w-[240px] items-center rounded-full bg-[var(--c0)] pl-3 text-[13px] font-semibold shadow-md">
              <span aria-hidden className="truncate py-1">{at.name}</span>
              <button type="button" onClick={() => shut.current?.()} aria-label={`Close ${at.name}`} className="pointer-events-auto inline-flex size-8 shrink-0 items-center justify-center rounded-full text-mut hover:text-ink"><X size={14} weight="bold" aria-hidden /></button>
            </span>
          )}
          {hit && (
            <div ref={card} role="region" aria-label="Selected on the map" aria-live="polite"
              className="absolute left-0 top-0 w-[min(320px,calc(100%-16px))] rounded-card border border-edge bg-card shadow-lg">
              {things ? (
                <ul className="max-h-[216px] overflow-y-auto overscroll-contain pr-9">
                  {things.map((t) => (
                    <li key={t.id} data-where={t.place ?? undefined} className="flex min-h-16 items-center gap-2.5 border-b border-line py-2 pl-3 pr-1 last:border-b-0">
                      <CategoryTile categoryKey={t.type} size={36} />
                      <Link href={`/e/${t.id}/${t.slug}`} className="min-w-0 flex-1 py-1">
                        <span className="line-clamp-2 text-sm font-semibold leading-snug">{t.name}</span>
                        <span className="block truncate text-xs text-mut">{[t.place ?? category(t.type).label, t.year].filter(Boolean).join(", ")}</span>
                      </Link>
                      <Tick entityId={t.id} done={t.done} logged={t.logged} name={t.name} rating={t.rating} listId={listId || undefined} via={t.via} way={t.way ?? way} saw={saw}
                        onTicked={(on) => setThings((all) => all?.map((x) => (x.id === t.id ? { ...x, done: on || !!x.via, logged: on } : x)) ?? null)} />
                    </li>
                  ))}
                  {!things.length && <li className="px-3 py-4 text-sm text-mut">Nothing on this list here</li>}
                </ul>
              ) : failed ? <p role="alert" className="px-3 py-4 pr-10 text-sm">That didn&rsquo;t load. Please tap again.</p>
                : <div className="m-3 mr-10 h-10 animate-pulse rounded-tile bg-bg" aria-label="Loading" />}
              <button type="button" onClick={() => setHit(null)} aria-label="Close" className="absolute right-0 top-0 inline-flex size-10 items-center justify-center text-mut hover:text-ink"><X size={16} aria-hidden /></button>
            </div>
          )}
        </>
      )}
    </dialog>
  );
}
