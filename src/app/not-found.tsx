import Link from "next/link";

export default function NotFound() {
  return (
    <main className="hue-top flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      <p className="font-display text-[56px] font-semibold leading-none tracking-[-0.04em]">404</p>
      <h1 className="mt-3 text-lg font-medium">This page isn&apos;t here</h1>
      <p className="mt-1 text-sm text-mut">The link may be old, or the list has moved.</p>
      <Link href="/" className="btn mt-6 inline-flex min-h-12 items-center rounded-button px-6 font-semibold text-white">Go home</Link>
    </main>
  );
}
