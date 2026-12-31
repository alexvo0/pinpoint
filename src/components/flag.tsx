import { FLAG_CODES } from "@/lib/flag-codes";

/**
 * A round country flag (circle-flags, MIT, served from /flags). Small and faded in list rows;
 * a list of countries shows it at full strength. Without a flag, the two letters.
 * `now`: at the top of a page, where a flag that comes in a moment after the words is seen as a flicker.
 */
export function Flag({ code, size = 24, strong = false, now = false }: { code: string | null; size?: number; strong?: boolean; now?: boolean }) {
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;
  const style = { width: size, height: size };
  if (!FLAG_CODES.has(code)) {
    return (
      <span aria-hidden style={{ ...style, fontSize: size * 0.38 }}
        className={`${strong ? "" : "flag-soft "}inline-flex shrink-0 items-center justify-center rounded-full bg-line font-semibold text-mut outline outline-1 outline-cl`}>
        {code}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/flags/${code.toLowerCase()}.svg`} alt="" width={size} height={size} loading={now ? "eager" : "lazy"} decoding={now ? "sync" : "async"}
      style={style} className={`${strong ? "" : "flag-soft "}shrink-0 rounded-full outline outline-1 -outline-offset-1 outline-black/10`} />
  );
}
