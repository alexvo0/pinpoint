import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAdminEntity, getCategories, getCountries, getThingChoices } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { ThingEditor } from "@/components/admin/thing-editor";

export const metadata: Metadata = { title: "Edit thing" };

export default function EditThingPage({ params }: PageProps<"/admin/things/[id]">) {
  return <AdminPage load={async () => {
    const { id } = await params;
    if (!/^\d{1,18}$/.test(id)) notFound();
    const [thing, countries, categories] = await Promise.all([getAdminEntity(id), getCountries(), getCategories()]);
    if (!thing) notFound();
    const details = await getThingChoices(id, thing.type);
    return <ThingEditor key={JSON.stringify(thing.fields)} thing={thing} details={details} countries={countries} categories={categories} />;
  }} />;
}
