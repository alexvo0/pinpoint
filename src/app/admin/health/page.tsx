import type { Metadata } from "next";
import { getHealth, getPace } from "@/lib/admin";
import { healthParts } from "@/lib/health-text";
import { AdminPage } from "@/components/admin/wait";
import { HealthView } from "@/components/admin/health";

export const metadata: Metadata = { title: "Health" };

export default function HealthPage() {
  return <AdminPage load={async () => {
    const [h, pace] = await Promise.all([getHealth(), getPace().catch(() => [])]);
    return <HealthView h={h} pace={pace} parts={healthParts(h)} />;
  }} />;
}
