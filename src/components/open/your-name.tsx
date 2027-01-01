"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { User } from "@phosphor-icons/react";
import { createClient } from "@/lib/supabase/client";

/** "What's your name?" for who came in by email, because an email doesn't say (Alex, 31 Dec 2026): right after the code, or on Home for who closed it there. */
export function YourName({ heading, onDone, onClose }: { heading: (says: string) => ReactNode; onDone: () => void; /** They closed the pop-up it stands in. */ onClose?: () => void }) {
  const [name, setName] = useState(""), [state, setState] = useState<"idle" | "busy" | "failed">("idle"), form = useRef<HTMLFormElement>(null), closed = useRef(onClose);
  useEffect(() => { closed.current = onClose; });
  useEffect(() => {
    const box = form.current?.closest("dialog"), tell = () => closed.current?.();
    box?.addEventListener("close", tell);
    return () => box?.removeEventListener("close", tell);
  }, []);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || state === "busy") return;
    setState("busy");
    const { error } = await createClient().rpc("my_first_name", { p_name: name });
    if (error) return setState("failed");
    onDone();
  };
  return (
    <form ref={form} onSubmit={save} className="text-center">
      {heading("What’s your name?")}
      <label className="mt-5 flex min-h-13 items-center gap-2.5 rounded-button bg-tint px-4 text-tk focus-within:outline-2 focus-within:outline-acc">
        <User size={20} aria-hidden className="shrink-0" />
        <input autoFocus required maxLength={60} autoComplete="name" autoCapitalize="words" aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} className="min-h-13 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-tk" />
      </label>
      <button type="submit" disabled={state === "busy"} className={`btn mt-2.5 w-full ${name.trim() && state !== "busy" ? "" : "opacity-50"}`}>Continue</button>
      <p role={state === "failed" ? "alert" : undefined} className={`mt-3 text-sm ${state === "failed" ? "font-medium text-bad" : "text-mut"}`}>{state === "failed" ? "That didn’t save. Try again." : "Others see this name."}</p>
    </form>
  );
}
