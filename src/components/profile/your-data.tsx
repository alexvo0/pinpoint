"use client";

import { useState, useTransition } from "react";
import { DownloadSimple, Trash } from "@phosphor-icons/react";
import { deleteAccount } from "@/app/account-actions";
import { Row } from "@/components/settings-rows";

function DownloadButton({ quiet = false }: { quiet?: boolean }) {
  return (
    <a href="/settings/logs" download
      className={`flex min-h-12 items-center justify-center gap-2 rounded-button px-5 text-[17px] font-semibold ${quiet ? "border border-cl bg-card" : "btn"}`}>
      <DownloadSimple size={21} aria-hidden />Download my logs
    </a>
  );
}

/** Take your logs with you as a spreadsheet. */
export function DownloadLogs() {
  return (
    <Row icon={<DownloadSimple size={22} weight="duotone" />} label="Download my logs">
      <p className="mb-4 px-1 text-mut">A spreadsheet with everything you ticked, logged or kept for later: the place, the date, your rating, notes and other details. Photos are not in it.</p>
      <DownloadButton />
    </Row>
  );
}

/** Two steps: what goes and what stays, then your username, so it never happens by accident. */
export function DeleteAccount({ username }: { username: string }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const same = typed.trim().replace(/^@/, "").toLowerCase() === username.toLowerCase();
  return (
    <Row icon={<Trash size={22} weight="duotone" />} label="Delete my account">
      <div className="px-1">
        <p className="text-mut">This removes your logs, photos, friends, profile and your own lists. It can&rsquo;t be undone. Back-up copies are gone within 31 days.</p>
        <p className="mt-2 text-mut">People who follow a list of yours keep a copy without your name.</p>
      </div>
      <div className="mt-4"><DownloadButton quiet /></div>
      <form className="mt-5 grid gap-2.5" onSubmit={(e) => {
        e.preventDefault();
        if (!same || busy) return;
        setError(null);
        start(async () => {
          const r = await deleteAccount(typed).catch(() => ({ ok: false as const, message: "That didn\u2019t work. Please try again." }));
          if (r) setError(r.message);
        });
      }}>
        <label className="grid gap-1.5 px-1 text-sm font-medium text-mut">
          <span>Type <b className="font-semibold text-ink">{username}</b> to go on</span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
            className="-mx-1 min-h-12 rounded-tabs border border-cl bg-card px-3.5 text-base font-normal text-ink focus-visible:-outline-offset-2" />
        </label>
        <button type="submit" disabled={!same || busy}
          className="min-h-12 rounded-button bg-[var(--motor-tint)] px-5 text-[17px] font-semibold text-[var(--motor-deep)] disabled:opacity-50">
          {busy ? "Deleting…" : "Delete my account"}
        </button>
        <p role="alert" className="px-1 text-sm font-medium text-[var(--motor-deep)] empty:hidden">{error}</p>
      </form>
    </Row>
  );
}
