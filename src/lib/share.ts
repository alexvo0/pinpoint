import { showToast } from "@/components/toast";

const ANYONE = "Anyone can open it, without an account";

/** Opens the phone's own share menu; copies the link where there is none. */
export async function sharePath(path: string, title: string, line = ANYONE) {
  const url = new URL(path, window.location.origin).toString();
  if (navigator.share) {
    try { await navigator.share({ title, url }); return; } catch (e) { if ((e as Error).name === "AbortError") return; }
  }
  await copyLink(path, line);
}

export async function copyLink(path: string, line = ANYONE) {
  const url = new URL(path, window.location.origin).toString();
  try { await navigator.clipboard.writeText(url); showToast({ title: "Link copied", line }); }
  catch { showToast({ title: "Copy this link", line: url }); }
}
