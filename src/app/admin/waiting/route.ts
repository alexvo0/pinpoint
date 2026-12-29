import { NextResponse } from "next/server";
import { getDrafts, getQueue, isAdmin, waitingIn } from "@/lib/admin";

/** The number beside "To review". Asked apart from the pages, so that none of them waits for the whole queue. */
export async function GET() {
  if (!(await isAdmin())) return new NextResponse(null, { status: 404 });
  const n = await Promise.all([getQueue(), getDrafts()]).then(([q, drafts]) => waitingIn(q, drafts)).catch(() => null);
  return n === null ? new NextResponse(null, { status: 503 }) : NextResponse.json({ n }, { headers: { "Cache-Control": "private, no-store" } });
}
