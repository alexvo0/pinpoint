"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { setUsername } from "@/app/profile-actions";
import { YourName } from "@/components/open/your-name";
import { Panel } from "@/components/panel";
import { PhotoPicker } from "@/components/profile/photo-picker";
import { createClient } from "@/lib/supabase/client";
import type { WelcomeAsk } from "@/lib/welcome";

const H2 = "font-display text-[28px] font-semibold leading-tight tracking-[-0.03em]";
const CLOSED = "welcome-closed";
const wasClosed = (username: string) => { try { return sessionStorage.getItem(CLOSED) === username; } catch { return false; } };

/** The first time on Home, by email and with Google alike: a photo and a username (Alex, 31 Dec 2026). Closed without either, it stands behind the bell. Who never said their name is asked that first, and again the next time. */
export function Welcome({ named, name, username, photo }: WelcomeAsk) {
  const router = useRouter(), box = useRef<HTMLDialogElement>(null), [typed, setTyped] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [busy, start] = useTransition();
  const now = typed ?? username, any = !!photo || now.trim().toLowerCase() !== username;
  const gone = useRef(false);
  // Not over something they opened meanwhile, and not again in this tab once closed: then it comes the next time.
  useEffect(() => { if (!gone.current && !document.querySelector("dialog[open]") && !wasClosed(username)) box.current?.showModal(); }, [username]);
  const closed = () => {
    gone.current = true;
    try { sessionStorage.setItem(CLOSED, username); } catch { /* A browser that keeps nothing. */ }
    if (named) void createClient().rpc("my_home_welcome", { p_do: "end" }).then((r) => r);
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!any || busy) return;
    setError(null);
    start(async () => {
      if (now.trim().toLowerCase() !== username) {
        const r = await setUsername(now).catch(() => ({ ok: false, error: undefined }));
        if (!r.ok) return setError(r.error ?? "That didn’t save. Try again.");
      }
      box.current?.close();
    });
  };
  return (
    <Panel ref={box} aria-label={named ? "Photo and username" : "What’s your name?"} onClose={closed}>
      <div className="px-5 pb-5 pt-5">
        {named ? (
          <form onSubmit={save}>
            <h2 tabIndex={-1} autoFocus className={`${H2} text-center outline-none`}>Photo and username</h2>
            <div className="flex justify-center pb-2 pt-6"><PhotoPicker name={name} photo={photo} size={96} /></div>
            <label className="mt-5 flex min-h-13 items-center rounded-button bg-tint px-4 text-tk focus-within:outline-2 focus-within:outline-acc">
              <span aria-hidden>@</span>
              <input required minLength={3} maxLength={30} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label="Your username" aria-invalid={!!error} value={now} onChange={(e) => { setTyped(e.target.value); setError(null); }} className="min-h-13 min-w-0 flex-1 bg-transparent pl-0.5 text-base text-ink outline-none" />
            </label>
            {error && <p role="alert" className="mt-2.5 text-center text-sm font-medium text-bad">{error}</p>}
            <button type="submit" disabled={busy} className={`btn mt-2.5 w-full ${any && !busy ? "" : "opacity-50"}`}>Done</button>
            <button type="button" onClick={() => box.current?.close()} className="mt-1 min-h-11 w-full text-sm font-medium text-mut">Later</button>
          </form>
        ) : <YourName heading={(says) => <h2 className={H2}>{says}</h2>} onDone={() => start(() => router.refresh())} />}
      </div>
    </Panel>
  );
}
