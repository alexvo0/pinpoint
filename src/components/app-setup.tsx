"use client";

import { useEffect } from "react";
import { keepAsk } from "@/lib/install";

/** For the app on a home screen: the page for no connection (public/sw.js), and the browser's question kept for Settings. */
export function AppSetup() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production") navigator.serviceWorker?.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
    // No preventDefault: a browser that wants to show its own line may.
    const ask = (e: Event) => keepAsk(e), done = () => keepAsk(null);
    window.addEventListener("beforeinstallprompt", ask);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", ask);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  return null;
}
