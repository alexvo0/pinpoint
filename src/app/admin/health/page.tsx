import type { Metadata } from "next";
import { getHealth } from "@/lib/admin";
import { healthParts } from "@/lib/health-text";
import { AdminPage } from "@/components/admin/wait";
import { HealthView } from "@/components/admin/health";

export const metadata: Metadata = { title: "Health" };

export default function HealthPage() {
  return <AdminPage load={async () => {
    const h = await getHealth();
    return <HealthView h={h} parts={healthParts(h)} />;
  }} />;
}
