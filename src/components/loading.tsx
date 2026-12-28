const BAR = "block rounded-full bg-off";

/** Rows on their way, in the shape they get, so nothing jumps when they are in. */
export function LoadingRows({ rows = 6, className = "" }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Loading" className={`card animate-pulse ${className}`}>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="flex min-h-[62px] items-center gap-3.5 border-b border-line px-4 last:border-b-0">
          <span className="size-10 shrink-0 rounded-tile bg-segb" />
          <span className="grid flex-1 gap-2"><span className={`${BAR} h-3.5 ${["w-2/5", "w-3/5", "w-1/2"][i % 3]}`} /><span className={`${BAR} h-2.5 w-1/4 opacity-60`} /></span>
        </span>
      ))}
    </div>
  );
}

/** The page of a list on its way: its name, its count and the first rows. */
export function LoadingList() {
  return (
    <div>
      <div className="flex min-h-11 animate-pulse items-center gap-3" aria-hidden><span className="size-11 shrink-0 rounded-tile bg-segb" /><span className={`${BAR} h-6 w-1/2 max-w-64`} /></div>
      <LoadingRows rows={8} className="mt-6" />
    </div>
  );
}
