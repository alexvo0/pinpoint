"use client";

import { setCategories, type CategoryRow } from "@/lib/categories";

/** Gives client components the categories as set in the back-end, before they draw. */
export function CategoryRows({ rows, children }: { rows: CategoryRow[]; children: React.ReactNode }) {
  setCategories(rows);
  return children;
}
