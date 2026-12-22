import type { Metadata } from "next";
import { getCategories } from "@/lib/admin";
import { AdminPage } from "@/components/admin/wait";
import { NewList } from "@/components/admin/new-list";

export const metadata: Metadata = { title: "New list" };

export default function NewListPage() {
  return <AdminPage load={async () => <NewList categories={await getCategories()} />} />;
}
