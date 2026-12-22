"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { setLogYear } from "@/app/actions";

/** On a log with no date: a small "Add a year" that asks only for the year. */
export function AddYear({ logId }: { logId: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const path = usePathname();
  const router = useRouter();
  const now = new Date().getFullYear();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="min-h-9 rounded-full bg-tint px-3 text-sm font-medium text-tk">Add a year</button>
    );
  }
  return (
    <select autoFocus aria-label="Year" disabled={pending} defaultValue=""
      className="min-h-9 rounded-full border border-cl bg-card px-3 text-sm"
      onBlur={(e) => { if (!e.target.value) setOpen(false); }}
      onChange={(e) => {
        const y = Number(e.target.value);
        if (!y) return;
        start(async () => { await setLogYear(logId, y, path); router.refresh(); });
      }}>
      <option value="">Year</option>
      {Array.from({ length: now - 1929 }, (_, i) => now - i).map((y) => <option key={y} value={y}>{y}</option>)}
    </select>
  );
}
