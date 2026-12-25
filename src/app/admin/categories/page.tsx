import type { Metadata } from "next";
import Link from "next/link";
import { getAdminCategories, getThemes } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { NewCategory } from "@/components/admin/category-editor";
import { Card } from "@/components/admin/ui";
import { CategoryTile } from "@/components/icon";

export const metadata: Metadata = { title: "Categories" };

export default function CategoriesPage() {
  return <AdminPage load={async () => {
    const [cats, themes] = await Promise.all([getAdminCategories(), getThemes()]);
    // One that shows under another stands right below it.
    cats.sort((a, b) => (a.fields.heading ?? a.fields.name).localeCompare(b.fields.heading ?? b.fields.name));
    const rows = cats.filter((c) => !c.fields.shown_under).flatMap((c) => [c, ...cats.filter((x) => x.fields.shown_under === c.key)]);
    const n = (x: number, one: string, many: string) => `${x.toLocaleString("en")} ${x === 1 ? one : many}`;
    return (
      <>
        <h1 className="mb-5 font-display text-[32px] font-semibold leading-none tracking-[-0.03em]">Categories</h1>
        <NewCategory />
        <Card className="overflow-hidden">
          <ul>
            {rows.map((c) => {
              const names = themes.filter((t) => c.fields.themes.includes(t.key)).map((t) => t.name).join(", ");
              const under = c.fields.shown_under && cats.find((x) => x.key === c.fields.shown_under)?.fields;
              return (
                <li key={c.key} className="border-b border-line last:border-b-0">
                  <Link href={`/admin/categories/${c.key}`} className={`flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-bg ${under ? "pl-10" : ""}`}>
                    <CategoryTile categoryKey={c.key} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{c.fields.heading ?? c.fields.name}{c.fields.heading && c.fields.heading !== c.fields.name && <span className="font-normal text-mut">, {c.fields.name.toLowerCase().replace("lego", "LEGO")}</span>}</span>
                      <span className="block text-sm text-mut">{under ? `Shown under ${under.heading ?? under.name}` : c.fields.used_for === "things" ? "Only a kind of thing" : names || "In no theme"}</span>
                    </span>
                    <span className="shrink-0 text-right text-sm text-mut">{n(c.lists, "list", "lists")}{c.fields.used_for !== "lists" && <><br />{n(c.things, "thing", "things")}</>}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      </>
    );
  }} />;
}
