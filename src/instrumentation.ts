import type { Instrumentation } from "next";

/** A page or an action that broke on the server goes on the page Health in the back-end: which one, never for whom. */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  // "Not found" and a redirect are errors to Next, not to us.
  if (process.env.NEXT_RUNTIME === "edge" || String((error as { digest?: string })?.digest ?? "").startsWith("NEXT_")) return;
  const { noteSlip } = await import("@/lib/health");
  await noteSlip(`page:${context.routePath.replace(/\/\([^)]*\)/g, "").replace(/\/page$/, "") || "/"}`, 0, "broke");
};
