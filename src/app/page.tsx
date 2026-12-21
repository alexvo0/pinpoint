/**
 * Holding page. The real screens are designed first (see docs/build-plan.md)
 * and built once their wireframes pass the usability test.
 */
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">Pinpoint</h1>
      <p className="max-w-sm text-base text-zinc-600 dark:text-zinc-400">
        Log once, count everywhere. Coming soon.
      </p>
    </main>
  );
}
