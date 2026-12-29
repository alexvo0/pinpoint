/** The look of a small button in a row. On its own, so a page that needs only this doesn't load all of logging. */
const CHIP = "tap-tall inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium";
export const chip = (on: boolean) => `${CHIP} ${on ? "border-ink bg-ink text-bg" : "border-edge bg-pill text-ink"}`;
