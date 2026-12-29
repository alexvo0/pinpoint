import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin/shell";
import { getDrafts, getHealthOff, getQueue, isAdmin } from "@/lib/admin";
import { APP_NAME } from "@/lib/site";

export const metadata: Metadata = { title: { default: "Back-end", template: `%s · ${APP_NAME} back-end` }, robots: { index: false, follow: false } };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <Suspense><Gate>{children}</Gate></Suspense>;
}

/** Nothing of the back-end is drawn for anyone else. The database refuses them as well. */
async function Gate({ children }: { children: React.ReactNode }) {
  if (!(await isAdmin())) notFound();
  const [q, drafts, off] = await Promise.all([getQueue(), getDrafts(), getHealthOff()]);
  return <AdminShell appName={APP_NAME} off={off} waiting={q.counts.reduce((n, c) => n + c.n, q.lists.length + q.things.length + q.answers.length + q.doubles.length + q.missing.length + drafts.length)}>{children}</AdminShell>;
}
