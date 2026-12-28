import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AdminPage } from "@/components/admin/wait";
import { ListPhotos } from "@/components/admin/list-photos";

type Row = { entities: { id: number; canonical_name: string; source: string; natural_key: string; attributes: Record<string, unknown>; entity_types: { key: string } } };
export default function ListPhotosPage({ params }: PageProps<"/admin/lists/[id]/photos">) {
  return <AdminPage load={async () => {
    const { id } = await params, supabase = await createClient();
    if (!/^\d{1,18}$/.test(id)) notFound();
    const [{ data: list }, { data, count }] = await Promise.all([
      supabase.from("lists").select("name").eq("id", id).maybeSingle(),
      supabase.from("list_members").select("entities!inner(id,canonical_name,source,natural_key,attributes,entity_types(key))", { count: "exact" }).eq("list_id", id).eq("excluded", false).order("sort_key").limit(40),
    ]);
    if (!list) notFound();
    const things = ((data ?? []) as unknown as Row[]).map(({ entities: e }) => ({ id: String(e.id), name: e.canonical_name, type: e.entity_types.key, qid: e.source === "wikidata" ? e.natural_key : typeof e.attributes.wikidata === "string" ? e.attributes.wikidata : null }));
    return <ListPhotos id={id} name={list.name} things={things} open={count ?? things.length} />;
  }} />;
}
