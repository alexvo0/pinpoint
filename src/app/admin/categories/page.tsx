import type { Metadata } from "next";
import { getAdminCategories, getThemes } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { CategoriesTable } from "@/components/admin/categories-table";

export const metadata: Metadata = { title: "Categories" };

export default function CategoriesPage() {
  return <AdminPage load={async () => {
    const [cats, themes] = await Promise.all([getAdminCategories(), getThemes()]);
    return <CategoriesTable cats={cats} themes={themes} />;
  }} />;
}
