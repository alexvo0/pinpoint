/** A person in a round: their photo, or the first letter of their name. */
export function Round({ name, photo, mine = false, size = 84 }: { name: string; photo: string | null; mine?: boolean; size?: number }) {
  return (
    <span aria-hidden style={{ width: size, height: size, fontSize: size * 0.38 }}
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold ${mine ? "bg-[#5B45F5] text-white" : "bg-tint text-tk"}`}>
      {photo
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={photo} alt="" width={size} height={size} className="size-full object-cover" />
        : [...name][0]?.toUpperCase()}
    </span>
  );
}
