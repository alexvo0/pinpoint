import { FLAG_CODES } from "@/lib/flag-codes";

/**
 * A round country flag (circle-flags, MIT, served from /flags). Small and faded in list rows;
 * a list of countries shows it at full strength. Without a flag, the two letters.
 */
export function Flag({ code, size = 24, strong = false }: { code: string | null; size?: number; strong?: boolean }) {
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;
  const style = { width: size, height: size, ...(strong ? {} : { opacity: 0.72, filter: "saturate(.75)" }) };
  if (!FLAG_CODES.has(code)) {
    return (
      <span aria-hidden style={{ ...style, fontSize: size * 0.38 }}
        className="inline-flex shrink-0 items-center justify-center rounded-full bg-line font-semibold text-mut outline outline-1 outline-cl">
        {code}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/flags/${code.toLowerCase()}.svg`} alt="" width={size} height={size} loading="lazy" decoding="async"
      style={style} className="shrink-0 rounded-full outline outline-1 -outline-offset-1 outline-black/10" />
  );
}
