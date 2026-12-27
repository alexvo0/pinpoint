import { hueVars, type Hue } from "@/lib/categories";

/** Soft colours for people without a photo. Violet isn't one of them: that is always you. */
const SOFT: Hue[] = ["travel", "nature", "motor", "cycling", "music", "cars", "lego", "football"];

/** Everybody keeps one colour everywhere, worked out from their username. */
function softOf(username: string): Hue {
  let n = 0;
  for (const c of username) n = (n * 31 + c.codePointAt(0)!) >>> 0;
  return SOFT[((n ^ (n >>> 13)) >>> 0) % SOFT.length];
}

/** A person in a round: their photo, or the first letter of their name. You are solid violet, others have a soft colour each. */
export function Round({ name, username, photo, mine = false, size = 84 }: { name: string; username?: string; photo: string | null; mine?: boolean; size?: number }) {
  const v = mine ? null : hueVars(softOf(username ?? name));
  return (
    <span aria-hidden style={{ width: size, height: size, fontSize: size * 0.38, ...(v && { background: v.tint, color: v.deep }) }}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ${mine ? "bg-[#5B45F5] text-white" : ""}`}>
      {photo
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={photo} alt="" width={size} height={size} className="size-full object-cover" />
        : [...name][0]?.toUpperCase()}
    </span>
  );
}
