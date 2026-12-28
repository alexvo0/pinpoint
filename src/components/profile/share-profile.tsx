"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Export, Eye, LinkSimple } from "@phosphor-icons/react";
import { Sheet } from "@/components/profile/sheet";
import { copyLink, sharePath } from "@/lib/share";

const ROUND = "inline-flex size-11 items-center justify-center rounded-full border border-edge bg-pill hover:bg-segb";
const LOOKS = ["dark", "light"] as const;
type Look = (typeof LOOKS)[number];

/** The link to somebody else's profile. */
export const ShareTheirs = ({ path, name }: { path: string; name: string }) => <button type="button" onClick={() => void sharePath(path, name)} aria-label={`Share the profile of ${name}`} className={ROUND}><Export size={22} aria-hidden /></button>;

/** Your profile as a picture for a story (counts and pins, dark or light), or as a link. */
export function ShareProfile({ path, title }: { path: string; title: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label="Share your profile" className={ROUND}><Export size={22} /></button>
      {open && <Sheet title="Share your profile" onClose={() => setOpen(false)}><Share path={path} title={title} /></Sheet>}
    </>
  );
}

function Share({ path, title }: { path: string; title: string }) {
  const [look, setLook] = useState<Look>("dark");
  const [urls, setUrls] = useState<Partial<Record<Look, string>>>({});
  const [failed, setFailed] = useState(false);
  const files = useRef<Partial<Record<Look, File>>>({});
  // Fetched when the sheet opens: phones only share a file straight after the tap, so it has to be here by then.
  useEffect(() => {
    const stop = new AbortController(), made: string[] = [];
    for (const l of LOOKS) {
      fetch(`${path}/picture?look=${l}`, { signal: stop.signal, cache: "no-store" })
        .then((r) => { if (!r.ok) throw new Error(); return r.blob(); })
        .then((b) => {
          files.current[l] = new File([b], "profile.jpg", { type: "image/jpeg" });
          const url = URL.createObjectURL(b);
          made.push(url);
          setUrls((now) => ({ ...now, [l]: url }));
        })
        .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    }
    return () => { stop.abort(); made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [path]);
  const share = async () => {
    const f = files.current[look], url = urls[look];
    if (!f || !url) return;
    if (navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f], title }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    a.click();
  };
  return (
    <>
      {failed && !urls[look] ? <p className="rounded-card border border-edge bg-card px-6 py-8 text-center text-sm text-mut">The picture didn&rsquo;t load. The link still works.</p> : (
        <div role="radiogroup" aria-label="Which picture" className="mx-auto grid max-w-[300px] grid-cols-2 gap-3 p-1">
          {LOOKS.map((l) => (
            <button key={l} type="button" role="radio" aria-checked={look === l} aria-label={l === "dark" ? "Dark" : "Light"} onClick={() => setLook(l)}
              className={`relative aspect-[9/16] overflow-hidden rounded-[20px] bg-segb ${look === l ? "outline-3 outline-offset-2 outline-acc" : "border border-cl"}`}>
              {urls[l]
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={urls[l]} alt="" className="size-full object-cover" />
                : <span className="absolute inset-0 animate-pulse bg-segb" role="status" aria-label="Making the picture" />}
            </button>
          ))}
        </div>
      )}
      <div className="mt-4 grid gap-2.5">
        <button type="button" onClick={share} disabled={!urls[look]} className="btn inline-flex w-full items-center justify-center gap-2 disabled:opacity-50">
          <Export size={20} weight="bold" aria-hidden />Share the picture
        </button>
        <button type="button" onClick={() => copyLink(path)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-button border border-edge bg-card font-semibold">
          <LinkSimple size={20} weight="bold" aria-hidden />Copy the link
        </button>
        <Link href={`${path}?look=everyone`} className="inline-flex min-h-11 items-center justify-center gap-2 font-medium text-acc"><Eye size={20} aria-hidden />See what others see</Link>
      </div>
    </>
  );
}

/** Only the link, for asking friends to add you. */
export function CopyProfileLink({ path }: { path: string }) {
  return (
    <button type="button" onClick={() => copyLink(path)} className="btn inline-flex items-center justify-center gap-2 px-6">
      <LinkSimple size={20} weight="bold" aria-hidden />Copy your link
    </button>
  );
}
