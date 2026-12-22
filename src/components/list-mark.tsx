import { MARK_LABEL, type Mark } from "@/lib/list-mark";

// Outline: "seal" from Phosphor Icons (MIT). The glyphs are ours, so they stay readable at 13 px.
const SEAL = "M240,128c0,10.44-7.51,18.27-14.14,25.18-3.77,3.94-7.67,8-9.14,11.57-1.36,3.27-1.44,8.69-1.52,13.94-.15,9.76-.31,20.82-8,28.51s-18.75,7.85-28.51,8c-5.25.08-10.67.16-13.94,1.52-3.57,1.47-7.63,5.37-11.57,9.14C146.27,232.49,138.44,240,128,240s-18.27-7.51-25.18-14.14c-3.94-3.77-8-7.67-11.57-9.14-3.27-1.36-8.69-1.44-13.94-1.52-9.76-.15-20.82-.31-28.51-8s-7.85-18.75-8-28.51c-.08-5.25-.16-10.67-1.52-13.94-1.47-3.57-5.37-7.63-9.14-11.57C23.51,146.27,16,138.44,16,128s7.51-18.27,14.14-25.18c3.77-3.94,7.67-8,9.14-11.57,1.36-3.27,1.44-8.69,1.52-13.94.15-9.76.31-20.82,8-28.51s18.75-7.85,28.51-8c5.25-.08,10.67-.16,13.94-1.52,3.57-1.47,7.63-5.37,11.57-9.14C109.73,23.51,117.56,16,128,16s18.27,7.51,25.18,14.14c3.94,3.77,8,7.67,11.57,9.14,3.27,1.36,8.69,1.44,13.94,1.52,9.76.15,20.82.31,28.51,8s7.85,18.75,8,28.51c.08,5.25.16,10.67,1.52,13.94,1.47,3.57,5.37,7.63,9.14,11.57C232.49,109.73,240,117.56,240,128Z";
const LOOK: Record<Mark, { fill: string; glyph: string; edge?: string }> = {
  pinpoint: { fill: "var(--mk-violet)", glyph: "#fff" },
  approved: { fill: "var(--mk-white)", glyph: "var(--mk-tick)", edge: "var(--mk-edge)" },
  unapproved: { fill: "var(--mk-grey)", glyph: "#fff" },
  organisation: { fill: "var(--mk-gold)", glyph: "var(--mk-gold-ink)" },
};

/** The seal that says who stands behind a list. Never used for things you logged: that is the square tick. */
export function ListMark({ mark, size = 16, className = "" }: { mark: Mark; size?: number; className?: string }) {
  const { fill, glyph, edge } = LOOK[mark];
  return (
    <svg role="img" aria-label={MARK_LABEL[mark]} width={size} height={size} viewBox="4 4 248 248" className={`shrink-0 overflow-visible ${className}`}>
      <path d={SEAL} fill={fill} stroke={edge} strokeWidth={edge ? 13 : undefined} />
      {mark === "unapproved" ? (
        <>
          <path d="M100 107a28 26 0 1 1 39 24c-8 5-11 8-11 16" fill="none" stroke={glyph} strokeWidth={20} strokeLinecap="round" />
          <circle cx={128} cy={178} r={12.5} fill={glyph} />
        </>
      ) : (
        <path d="M89 131l27 27 52-56" fill="none" stroke={glyph} strokeWidth={22} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}
