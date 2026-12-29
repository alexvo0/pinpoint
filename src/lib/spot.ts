/**
 * Where the phone is, for putting the nearest first. About a hundred metres is enough. It lives only in this open page:
 * never in the address, a cookie or storage, and the server uses it for one answer.
 */
export type Spot = { lat: number; lng: number };
export type SpotState = { at: Spot | null; looking: boolean; /** Not allowed, or not found. */ failed: "no" | "denied" | null };

const NONE: SpotState = { at: null, looking: false, failed: null };
let state = NONE, found = 0;
const listeners = new Set<() => void>();
const set = (next: SpotState) => { state = next; listeners.forEach((l) => l()); };
/** Somebody walks on: after this long it looks again. */
const FRESH = 120_000;

export const spotState = () => state;
export const noSpotState = () => NONE;
export function onSpot(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

/** Only after a tap, because the browser may ask for permission. */
export function findSpot() {
  if (state.looking || (state.at && Date.now() - found < FRESH)) return;
  if (!("geolocation" in navigator)) return set({ at: null, looking: false, failed: "no" });
  set({ ...state, looking: true, failed: null });
  const round = (v: number) => Math.round(v * 1000) / 1000;
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    found = Date.now();
    const at = { lat: round(coords.latitude), lng: round(coords.longitude) };
    // The same spot stays the same object, so nothing is asked twice.
    set({ at: state.at?.lat === at.lat && state.at.lng === at.lng ? state.at : at, looking: false, failed: null });
  }, (e) => set({ at: null, looking: false, failed: e.code === e.PERMISSION_DENIED ? "denied" : "no" }), { maximumAge: FRESH, timeout: 10_000 });
}

/** Looks by itself for somebody who allowed it before, and never asks. */
export function findSpotQuietly() {
  navigator.permissions?.query({ name: "geolocation" }).then((p) => { if (p.state === "granted") findSpot(); }).catch(() => {});
}

/** "350 m", "1.2 km", "2,310 km". */
export const distance = (m: number) => (m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} m`
  : `${(m / 1000).toLocaleString("en", { maximumFractionDigits: m < 9500 ? 1 : 0 })} km`);

/** Kilometres between two spots, close enough to say what is near. */
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
