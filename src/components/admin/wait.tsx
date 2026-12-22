import { Suspense } from "react";
import { notFound } from "next/navigation";
import { isAdmin } from "@/lib/admin";

/** Pages draw beside the layout, so each one checks as well before it reads anything. */
export function AdminPage({ load }: { load: () => Promise<React.ReactNode> }) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-card bg-card/60" aria-label="Loading" />}>
      <Content load={load} />
    </Suspense>
  );
}
async function Content({ load }: { load: () => Promise<React.ReactNode> }) {
  if (!(await isAdmin())) notFound();
  return load();
}
