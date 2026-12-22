import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAdminCategories, getLogDetails, getThemes } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { CategoryEditor } from "@/components/admin/category-editor";

export const metadata: Metadata = { title: "Edit category" };

export default function EditCategoryPage({ params }: PageProps<"/admin/categories/[key]">) {
  return <AdminPage load={async () => {
    const [{ key }, cats, themes, details] = await Promise.all([params, getAdminCategories(), getThemes(), getLogDetails()]);
    const cat = cats.find((c) => c.key === key);
    if (!cat) notFound();
    return <CategoryEditor key={JSON.stringify(cat.fields)} cat={cat} all={cats} themes={themes} details={details} />;
  }} />;
}
