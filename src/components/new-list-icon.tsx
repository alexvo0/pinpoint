/** A list with a pencil: make a list of your own. The plus is for logging something. */
export function NewListIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3.5 6h15M3.5 11.5h8.5M3.5 17h4.5" />
      <path d="M11.5 20.5v-2.9l6.6-6.6a1.4 1.4 0 0 1 2 0l.9.9a1.4 1.4 0 0 1 0 2l-6.6 6.6zM16.4 12.7l2.9 2.9" />
    </svg>
  );
}
