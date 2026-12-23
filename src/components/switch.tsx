/** The drawing of a switch; the button around it has role="switch" and says whether it is on. */
export function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors ${on ? "bg-[var(--b2)]" : "bg-ring"}`}>
      <span className={`absolute left-[3px] top-[3px] size-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
    </span>
  );
}
