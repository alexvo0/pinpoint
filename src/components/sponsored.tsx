import { SPONSORED } from "@/lib/own-lists";

/** For a list its maker is paid for: small, grey and in italics (Alex, 27 Dec 2026). The grey is the lightest that is still easy to read on every ground (4.5 to 1). */
export const Sponsored = ({ photo = false, className = "" }: { /** On top of a photo. */ photo?: boolean; className?: string }) => <span className={`text-[13px] font-normal italic ${photo ? "text-white/80" : "text-mut"} ${className}`}>{SPONSORED}</span>;
